const fs = require("fs");
const path = require("path");
const solc = require("solc");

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

const files = ["TestToken.sol", "WrappedToken.sol", "SourceBridge.sol", "DestBridge.sol"];
const sources = {};
for (const f of files) {
  sources[f] = { content: fs.readFileSync(path.join(contractsDir, f), "utf8") };
}

const input = {
  language: "Solidity",
  sources,
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));

let hasError = false;
if (output.errors) {
  for (const err of output.errors) {
    if (err.severity === "error") {
      hasError = true;
      console.log("ERROR:", err.formattedMessage);
    } else {
      console.log("WARNING:", err.formattedMessage);
    }
  }
}

if (!hasError) {
  console.log("\n✅ All contracts compiled successfully:");
  for (const f of files) {
    const contractNames = Object.keys(output.contracts[f] || {});
    for (const name of contractNames) {
      const bytecodeLen = output.contracts[f][name].evm.bytecode.object.length / 2;
      console.log(`   - ${f}::${name}  (${bytecodeLen} bytes bytecode)`);
    }
  }
  process.exit(0);
} else {
  process.exit(1);
}
