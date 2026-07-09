require("dotenv").config();
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { compileAll } = require("./compile");

// Usage: node scripts/bridge-tokens.js <amount in RBTT, e.g. 10>
async function main() {
  const amountArg = process.argv[2] || "10";
  const { PRIVATE_KEY, SEPOLIA_RPC_URL } = process.env;
  if (!PRIVATE_KEY) throw new Error("Set PRIVATE_KEY in .env");

  const deployment = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployment-sepolia.json"), "utf8"));
  const artifacts = compileAll();

  const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

  const testToken = new ethers.Contract(deployment.testToken, artifacts.TestToken.abi, wallet);
  const sourceBridge = new ethers.Contract(deployment.sourceBridge, artifacts.SourceBridge.abi, wallet);

  const amount = ethers.parseEther(amountArg);

  // Make sure the wallet actually has test tokens to bridge
  const balance = await testToken.balanceOf(wallet.address);
  if (balance < amount) {
    console.log(`Balance too low (${ethers.formatEther(balance)} RBTT). Minting from faucet()...`);
    const mintTx = await testToken.faucet(wallet.address, amount);
    await mintTx.wait();
    console.log("Faucet tx:", mintTx.hash);
  }

  console.log(`\nStep 1/2: approve(${amountArg} RBTT)`);
  const approveTx = await testToken.approve(deployment.sourceBridge, amount);
  await approveTx.wait();
  console.log("approve() tx:", approveTx.hash);

  console.log(`\nStep 2/2: lock(${amountArg} RBTT) -> bridging to Redbelly Testnet`);
  const lockTx = await sourceBridge.lock(wallet.address, amount);
  const receipt = await lockTx.wait();
  console.log("lock() tx:", lockTx.hash);
  console.log("block:", receipt.blockNumber);

  console.log("\n✅ Locked on Sepolia. The relayer (must be running) will mint wRBTT on Redbelly Testnet within ~", "8-16s.");
  console.log("Verify on Sepolia explorer: https://sepolia.etherscan.io/tx/" + lockTx.hash);
  console.log("Then check your wRBTT balance / mint tx on Redbelly explorer: https://explorer.redbelly.network");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
