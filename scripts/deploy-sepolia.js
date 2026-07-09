require("dotenv").config();
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { compileAll } = require("./compile");

async function main() {
  const { PRIVATE_KEY, SEPOLIA_RPC_URL, RELAYER_ADDRESS } = process.env;
  if (!PRIVATE_KEY) throw new Error("Set PRIVATE_KEY in .env (deployer wallet, needs Sepolia ETH)");
  if (!SEPOLIA_RPC_URL) throw new Error("Set SEPOLIA_RPC_URL in .env");
  if (!RELAYER_ADDRESS) throw new Error("Set RELAYER_ADDRESS in .env (the wallet address the relayer script will use)");

  console.log("Compiling contracts...");
  const artifacts = compileAll();

  const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  console.log("Deploying from:", wallet.address);

  const balance = await provider.getBalance(wallet.address);
  console.log("Sepolia ETH balance:", ethers.formatEther(balance));
  if (balance === 0n) {
    console.warn("⚠️  Zero balance — get Sepolia ETH from a faucet before this will work (see README troubleshooting).");
  }

  console.log("\nDeploying TestToken...");
  const TestToken = new ethers.ContractFactory(artifacts.TestToken.abi, artifacts.TestToken.bytecode, wallet);
  const testToken = await TestToken.deploy();
  await testToken.waitForDeployment();
  const testTokenAddr = await testToken.getAddress();
  console.log("TestToken deployed:", testTokenAddr);

  console.log("\nDeploying SourceBridge...");
  const SourceBridge = new ethers.ContractFactory(artifacts.SourceBridge.abi, artifacts.SourceBridge.bytecode, wallet);
  const sourceBridge = await SourceBridge.deploy(testTokenAddr, RELAYER_ADDRESS);
  await sourceBridge.waitForDeployment();
  const sourceBridgeAddr = await sourceBridge.getAddress();
  console.log("SourceBridge deployed:", sourceBridgeAddr);

  const deployment = {
    network: "sepolia",
    chainId: 11155111,
    testToken: testTokenAddr,
    sourceBridge: sourceBridgeAddr,
    relayer: RELAYER_ADDRESS,
    deployer: wallet.address,
    deployedAt: new Date().toISOString(),
  };
  const outPath = path.join(__dirname, "..", "deployment-sepolia.json");
  fs.writeFileSync(outPath, JSON.stringify(deployment, null, 2));
  console.log("\n✅ Saved deployment info to", outPath);
  console.log("\nNext: fund your own wallet with TestToken via testToken.faucet(yourAddress, amount),");
  console.log("then run deploy-redbelly.js, then start the relayer.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
