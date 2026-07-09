// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestToken
/// @notice Simple mintable ERC20 deployed on Sepolia, used as the asset we bridge to Redbelly Testnet.
/// @dev For demo purposes only. Deployer receives an initial supply and can mint more test tokens freely.
contract TestToken is ERC20 {
    constructor() ERC20("Redbelly Bridge Test Token", "RBTT") {
        _mint(msg.sender, 1_000_000 ether);
    }

    /// @notice Mint additional test tokens to any address. Open on purpose — this is testnet play money.
    function faucet(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
