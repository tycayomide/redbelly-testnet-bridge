const { ethers } = require("ethers");
const { compileAll } = require("./scripts/compile");

async function main() {
  const artifacts = compileAll();
  const provider = new ethers.JsonRpcProvider("http://127.0.0.1:8545");
  const deployer = await provider.getSigner(0);
  const relayer = await provider.getSigner(1);
  const alice = await provider.getSigner(3); // fresh account, no prior approvals/state

  const relayerAddr = await relayer.getAddress();
  const aliceAddr = await alice.getAddress();

  const TestToken = new ethers.ContractFactory(artifacts.TestToken.abi, artifacts.TestToken.bytecode, deployer);
  const testToken = await TestToken.deploy();
  await testToken.waitForDeployment();

  const SourceBridge = new ethers.ContractFactory(artifacts.SourceBridge.abi, artifacts.SourceBridge.bytecode, deployer);
  const sourceBridge = await SourceBridge.deploy(await testToken.getAddress(), relayerAddr);
  await sourceBridge.waitForDeployment();

  const WrappedToken = new ethers.ContractFactory(artifacts.WrappedToken.abi, artifacts.WrappedToken.bytecode, deployer);
  const wrappedToken = await WrappedToken.deploy();
  await wrappedToken.waitForDeployment();

  const DestBridge = new ethers.ContractFactory(artifacts.DestBridge.abi, artifacts.DestBridge.bytecode, deployer);
  const destBridge = await DestBridge.deploy(await wrappedToken.getAddress(), relayerAddr);
  await destBridge.waitForDeployment();
  await (await wrappedToken.connect(deployer).transferOwnership(await destBridge.getAddress())).wait();

  const report = {};

  // Deployment costs
  report["Deploy TestToken"] = (await provider.getTransactionReceipt(testToken.deploymentTransaction().hash)).gasUsed.toString();
  report["Deploy SourceBridge"] = (await provider.getTransactionReceipt(sourceBridge.deploymentTransaction().hash)).gasUsed.toString();
  report["Deploy WrappedToken"] = (await provider.getTransactionReceipt(wrappedToken.deploymentTransaction().hash)).gasUsed.toString();
  report["Deploy DestBridge"] = (await provider.getTransactionReceipt(destBridge.deploymentTransaction().hash)).gasUsed.toString();

  await (await testToken.connect(deployer).faucet(aliceAddr, ethers.parseEther("20000"))).wait();

  // Measure across different transaction sizes
  for (const amountStr of ["1", "100", "10000"]) {
    const amount = ethers.parseEther(amountStr);

    const approveTx = await testToken.connect(alice).approve(await sourceBridge.getAddress(), amount);
    const approveReceipt = await approveTx.wait();
    report[`approve() [${amountStr} tokens]`] = approveReceipt.gasUsed.toString();

    const lockTx = await sourceBridge.connect(alice).lock(aliceAddr, amount);
    const lockReceipt = await lockTx.wait();
    report[`lock() [${amountStr} tokens]`] = lockReceipt.gasUsed.toString();

    const lockedEvent = lockReceipt.logs
      .map((l) => { try { return sourceBridge.interface.parseLog(l); } catch { return null; } })
      .find((e) => e && e.name === "Locked");

    const mintTx = await destBridge.connect(relayer).mint(aliceAddr, amount, lockedEvent.args.nonce);
    const mintReceipt = await mintTx.wait();
    report[`mint() [claim, ${amountStr} tokens]`] = mintReceipt.gasUsed.toString();
  }

  console.log("\n=== Gas Report (measured on local EVM, London/Cancun rules — Sepolia and Redbelly Testnet will be close to identical since amounts don't change storage-slot counts) ===\n");
  for (const [op, gas] of Object.entries(report)) {
    console.log(op.padEnd(30), gas);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
