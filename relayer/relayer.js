require("dotenv").config();
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");
const { compileAll } = require("../scripts/compile");

// Polling interval. Public RPCs frequently drop WebSocket subscriptions or rate-limit them,
// so this relayer polls for logs in bounded block ranges instead of using eth_subscribe.
// This is deliberate — see the Troubleshooting section in TECHNICAL_GUIDE.md.
const POLL_INTERVAL_MS = 8000;
const MAX_BLOCK_RANGE = 2000; // stay under most public RPCs' getLogs range limits

async function main() {
  const {
    PRIVATE_KEY,
    SEPOLIA_RPC_URL,
    REDBELLY_TESTNET_RPC_URL,
  } = process.env;

  if (!PRIVATE_KEY) throw new Error("Set PRIVATE_KEY in .env (must match RELAYER_ADDRESS used at deploy time)");

  const sepoliaDeployment = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployment-sepolia.json"), "utf8"));
  const redbellyDeployment = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployment-redbelly.json"), "utf8"));

  const artifacts = compileAll();

  const sepoliaProvider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
  const redbellyProvider = new ethers.JsonRpcProvider(REDBELLY_TESTNET_RPC_URL);

  const relayerOnSepolia = new ethers.Wallet(PRIVATE_KEY, sepoliaProvider);
  const relayerOnRedbelly = new ethers.Wallet(PRIVATE_KEY, redbellyProvider);

  const sourceBridge = new ethers.Contract(sepoliaDeployment.sourceBridge, artifacts.SourceBridge.abi, relayerOnSepolia);
  const destBridge = new ethers.Contract(redbellyDeployment.destBridge, artifacts.DestBridge.abi, relayerOnRedbelly);

  console.log("Relayer address:", relayerOnSepolia.address);
  console.log("Watching SourceBridge:", sepoliaDeployment.sourceBridge, "on Sepolia");
  console.log("Watching DestBridge:  ", redbellyDeployment.destBridge, "on Redbelly Testnet");

  let lastSepoliaBlock = await sepoliaProvider.getBlockNumber();
  let lastRedbellyBlock = await redbellyProvider.getBlockNumber();
  console.log(`Starting from Sepolia block ${lastSepoliaBlock}, Redbelly block ${lastRedbellyBlock}\n`);

  async function pollLockedEvents() {
    const currentBlock = await sepoliaProvider.getBlockNumber();
    if (currentBlock <= lastSepoliaBlock) return;

    const toBlock = Math.min(currentBlock, lastSepoliaBlock + MAX_BLOCK_RANGE);
    const events = await sourceBridge.queryFilter(sourceBridge.filters.Locked(), lastSepoliaBlock + 1, toBlock);

    for (const event of events) {
      const { sender, recipient, amount, nonce } = event.args;
      console.log(`[Sepolia] Locked event: sender=${sender} recipient=${recipient} amount=${ethers.formatEther(amount)} nonce=${nonce}`);

      const alreadyProcessed = await destBridge.processedMints(nonce);
      if (alreadyProcessed) {
        console.log(`  nonce ${nonce} already minted, skipping`);
        continue;
      }

      try {
        const tx = await destBridge.mint(recipient, amount, nonce);
        const receipt = await tx.wait();
        console.log(`  ✅ Minted on Redbelly Testnet. tx: ${tx.hash} (block ${receipt.blockNumber})`);
      } catch (err) {
        console.error(`  ❌ mint() failed for nonce ${nonce}:`, err.reason || err.message);
      }
    }

    lastSepoliaBlock = toBlock;
  }

  async function pollBurnedEvents() {
    const currentBlock = await redbellyProvider.getBlockNumber();
    if (currentBlock <= lastRedbellyBlock) return;

    const toBlock = Math.min(currentBlock, lastRedbellyBlock + MAX_BLOCK_RANGE);
    const events = await destBridge.queryFilter(destBridge.filters.Burned(), lastRedbellyBlock + 1, toBlock);

    for (const event of events) {
      const { sender, recipient, amount, nonce } = event.args;
      console.log(`[Redbelly] Burned event: sender=${sender} recipient=${recipient} amount=${ethers.formatEther(amount)} nonce=${nonce}`);

      const alreadyProcessed = await sourceBridge.processedUnlocks(nonce);
      if (alreadyProcessed) {
        console.log(`  nonce ${nonce} already unlocked, skipping`);
        continue;
      }

      try {
        const tx = await sourceBridge.unlock(recipient, amount, nonce);
        const receipt = await tx.wait();
        console.log(`  ✅ Unlocked on Sepolia. tx: ${tx.hash} (block ${receipt.blockNumber})`);
      } catch (err) {
        console.error(`  ❌ unlock() failed for nonce ${nonce}:`, err.reason || err.message);
      }
    }

    lastRedbellyBlock = toBlock;
  }

  console.log("Relayer running. Waiting for bridge activity... (Ctrl+C to stop)\n");
  setInterval(() => {
    pollLockedEvents().catch((e) => console.error("Error polling Sepolia:", e.message));
    pollBurnedEvents().catch((e) => console.error("Error polling Redbelly:", e.message));
  }, POLL_INTERVAL_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
