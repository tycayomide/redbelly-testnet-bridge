require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const PRIVATE_KEY = process.env.PRIVATE_KEY || "0x1111111111111111111111111111111111111111111111111111111111111111".slice(0, 66);

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: { enabled: true, runs: 200 },
    },
  },
  networks: {
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
      accounts: [PRIVATE_KEY],
      chainId: 11155111,
    },
    redbellyTestnet: {
      url: process.env.REDBELLY_TESTNET_RPC_URL || "https://rpc-testnet.redbelly.network",
      accounts: [PRIVATE_KEY],
      chainId: 153,
    },
    hardhat: {
      // local network for compiling/testing before touching real testnets
    },
  },
};
