const fs = require("fs");
const path = require("path");
const solc = require("solc");
const { ethers } = require("ethers");

const contractsDir = path.join(__dirname, "contracts");
const nodeModules = path.join(__dirname, "node_modules");

function findImports(importPath) {
  try {
    const resolved = importPath.startsWith("@")
      ? path.join(nodeModules, importPath)
      : path.join(contractsDir, importPath);
    return { contents: fs.readFileSync(resolved, "utf8") };
  } catch (e) {
    return { error: "File not found: " + importPath };
  }
}

function compile() {
  const files = ["TestToken.sol", "WrappedToken.sol", "SourceBridge.sol", "DestBridge.sol"];
  const sources = {};
  for (const f of files) sources[f] = { content: fs.readFileSync(path.join(contractsDir, f), "utf8") };

  const input = {
    language: "Solidity",
    sources,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
  const artifacts = {};
  for (const f of files) {
    for (const name of Object.keys(output.contracts[f])) {
      artifacts[name] = {
        abi: output.contracts[f][name].abi,
        bytecode: "0x" + output.contracts[f][name].evm.bytecode.object,
      };
    }
  }
  return artifacts;
}

async function main() {
  console.log("Compiling contracts...");
  const artifacts = compile();

  const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
  const deployer = await provider.getSigner(0); // acts as bridge owner + deployer on BOTH simulated chains
  const relayer = await provider.getSigner(1); // acts as the off-chain relayer
  const alice = await provider.getSigner(2); // the end user bridging tokens

  const deployerAddr = await deployer.getAddress();
  const relayerAddr = await relayer.getAddress();
  const aliceAddr = await alice.getAddress();

  console.log("\n--- Simulated deployment: 'Sepolia' side ---");
  const TestToken = new ethers.ContractFactory(artifacts.TestToken.abi, artifacts.TestToken.bytecode, deployer);
  const testToken = await TestToken.deploy();
  await testToken.waitForDeployment();
  console.log("TestToken deployed at:", await testToken.getAddress());

  const SourceBridge = new ethers.ContractFactory(artifacts.SourceBridge.abi, artifacts.SourceBridge.bytecode, deployer);
  const sourceBridge = await SourceBridge.deploy(await testToken.getAddress(), relayerAddr);
  await sourceBridge.waitForDeployment();
  console.log("SourceBridge deployed at:", await sourceBridge.getAddress());

  console.log("\n--- Simulated deployment: 'Redbelly Testnet' side ---");
  const WrappedToken = new ethers.ContractFactory(artifacts.WrappedToken.abi, artifacts.WrappedToken.bytecode, deployer);
  const wrappedToken = await WrappedToken.deploy();
  await wrappedToken.waitForDeployment();
  console.log("WrappedToken deployed at:", await wrappedToken.getAddress());

  const DestBridge = new ethers.ContractFactory(artifacts.DestBridge.abi, artifacts.DestBridge.bytecode, deployer);
  const destBridge = await DestBridge.deploy(await wrappedToken.getAddress(), relayerAddr);
  await destBridge.waitForDeployment();
  console.log("DestBridge deployed at:", await destBridge.getAddress());

  // Hand mint authority over to DestBridge
  const wrappedTokenAsDeployer = wrappedToken.connect(deployer);
  await (await wrappedTokenAsDeployer.transferOwnership(await destBridge.getAddress())).wait();
  console.log("WrappedToken ownership transferred to DestBridge");

  // Give alice some TestToken to bridge
  await (await testToken.connect(deployer).faucet(aliceAddr, ethers.parseEther("100"))).wait();
  console.log(`\nAlice funded with 100 RBTT on 'Sepolia'. Balance:`, ethers.formatEther(await testToken.balanceOf(aliceAddr)));

  console.log("\n=== FORWARD BRIDGE: Sepolia -> Redbelly Testnet ===");
  const amount = ethers.parseEther("25");

  console.log("Step 1: approve()");
  await (await testToken.connect(alice).approve(await sourceBridge.getAddress(), amount)).wait();

  console.log("Step 2: lock() on SourceBridge");
  const lockTx = await sourceBridge.connect(alice).lock(aliceAddr, amount);
  const lockReceipt = await lockTx.wait();
  const lockedEvent = lockReceipt.logs
    .map((l) => { try { return sourceBridge.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "Locked");
  console.log("  Locked event -> nonce:", lockedEvent.args.nonce.toString(), "amount:", ethers.formatEther(lockedEvent.args.amount));
  console.log("  tx hash (local):", lockTx.hash);

  console.log("Step 3: relayer observes Locked event and calls mint() on DestBridge");
  const mintTx = await destBridge.connect(relayer).mint(aliceAddr, lockedEvent.args.amount, lockedEvent.args.nonce);
  await mintTx.wait();
  console.log("  tx hash (local):", mintTx.hash);

  const wrappedBal = await wrappedToken.balanceOf(aliceAddr);
  console.log(`\nAlice's wRBTT balance on 'Redbelly Testnet':`, ethers.formatEther(wrappedBal));
  if (wrappedBal !== amount) throw new Error("FAIL: minted amount does not match locked amount");

  console.log("\nReplay protection check: relayer tries to mint the same nonce again...");
  try {
    await destBridge.connect(relayer).mint(aliceAddr, amount, lockedEvent.args.nonce);
    throw new Error("FAIL: duplicate mint should have reverted but did not");
  } catch (e) {
    if (e.message.includes("already processed")) {
      console.log("  correctly reverted with 'already processed'");
    } else {
      throw e;
    }
  }

  console.log("\n=== RETURN BRIDGE: Redbelly Testnet -> Sepolia ===");
  console.log("Step 1: burn() on DestBridge");
  const burnTx = await destBridge.connect(alice).burn(aliceAddr, amount);
  const burnReceipt = await burnTx.wait();
  const burnedEvent = burnReceipt.logs
    .map((l) => { try { return destBridge.interface.parseLog(l); } catch { return null; } })
    .find((e) => e && e.name === "Burned");
  console.log("  Burned event -> nonce:", burnedEvent.args.nonce.toString());
  console.log("  tx hash (local):", burnTx.hash);

  console.log("Step 2: relayer observes Burned event and calls unlock() on SourceBridge");
  const unlockTx = await sourceBridge.connect(relayer).unlock(aliceAddr, burnedEvent.args.amount, burnedEvent.args.nonce);
  await unlockTx.wait();
  console.log("  tx hash (local):", unlockTx.hash);

  const finalBalance = await testToken.balanceOf(aliceAddr);
  console.log(`\nAlice's final RBTT balance on 'Sepolia':`, ethers.formatEther(finalBalance));
  if (finalBalance !== ethers.parseEther("100")) throw new Error("FAIL: round trip did not return full balance");

  console.log("\n✅ Full round-trip bridge flow (lock -> mint -> burn -> unlock) passed with correct balances and replay protection.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
