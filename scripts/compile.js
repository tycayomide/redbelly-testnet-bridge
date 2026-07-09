const fs = require("fs");
const path = require("path");
const solc = require("solc");

const contractsDir = path.join(__dirname, "..", "contracts");
const nodeModules = path.join(__dirname, "..", "node_modules");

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

/**
 * Compiles all bridge contracts using the pure-JS solc package (no native binary download).
 * This sidesteps a common setup failure where corporate/campus networks or CI sandboxes block
 * binaries.soliditylang.org, which is what Hardhat's default compiler downloader hits.
 */
function compileAll() {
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

  if (output.errors) {
    const fatal = output.errors.filter((e) => e.severity === "error");
    if (fatal.length) {
      fatal.forEach((e) => console.error(e.formattedMessage));
      throw new Error("Compilation failed — see errors above.");
    }
  }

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

module.exports = { compileAll };
