require("dotenv").config();
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { compileAll } = require("./compile");

async function main() {
  const { PRIVATE_KEY, REDBELLY_TESTNET_RPC_URL, RELAYER_ADDRESS } = process.env;
  if (!PRIVATE_KEY) throw new Error("Set PRIVATE_KEY in .env");
  if (!REDBELLY_TESTNET_RPC_URL) throw new Error("Set REDBELLY_TESTNET_RPC_URL in .env (default: https://rpc-testnet.redbelly.network)");
  if (!RELAYER_ADDRESS) throw new Error("Set RELAYER_ADDRESS in .env");

  console.log("Compiling contracts...");
  const artifacts = compileAll();

  const provider = new ethers.JsonRpcProvider(REDBELLY_TESTNET_RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  console.log("Deploying from:", wallet.address);

  const network = await provider.getNetwork();
  console.log("Connected chainId:", network.chainId.toString(), "(expected 153)");

  const balance = await provider.getBalance(wallet.address);
  console.log("Redbelly Testnet RBNT balance:", ethers.formatEther(balance));
  if (balance === 0n) {
    console.warn("⚠️  Zero balance — claim RBNT from the Redbelly Testnet faucet first (0.01 RBNT/day, see README).");
  }

  console.log("\nDeploying WrappedToken...");
  const WrappedToken = new ethers.ContractFactory(artifacts.WrappedToken.abi, artifacts.WrappedToken.bytecode, wallet);
  const wrappedToken = await WrappedToken.deploy();
  await wrappedToken.waitForDeployment();
  const wrappedTokenAddr = await wrappedToken.getAddress();
  console.log("WrappedToken deployed:", wrappedTokenAddr);

  console.log("\nDeploying DestBridge...");
  const DestBridge = new ethers.ContractFactory(artifacts.DestBridge.abi, artifacts.DestBridge.bytecode, wallet);
  const destBridge = await DestBridge.deploy(wrappedTokenAddr, RELAYER_ADDRESS);
  await destBridge.waitForDeployment();
  const destBridgeAddr = await destBridge.getAddress();
  console.log("DestBridge deployed:", destBridgeAddr);

  console.log("\nTransferring WrappedToken ownership to DestBridge (so it can mint/burn)...");
  const tx = await wrappedToken.transferOwnership(destBridgeAddr);
  await tx.wait();
  console.log("Ownership transferred. tx:", tx.hash);

  const deployment = {
    network: "redbellyTestnet",
    chainId: 153,
    wrappedToken: wrappedTokenAddr,
    destBridge: destBridgeAddr,
    relayer: RELAYER_ADDRESS,
    deployer: wallet.address,
    deployedAt: new Date().toISOString(),
  };
  const outPath = path.join(__dirname, "..", "deployment-redbelly.json");
  fs.writeFileSync(outPath, JSON.stringify(deployment, null, 2));
  console.log("\n✅ Saved deployment info to", outPath);
  console.log("\nBoth sides deployed. Now start the relayer: npm run relayer");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
