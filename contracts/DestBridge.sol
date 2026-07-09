// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "./WrappedToken.sol";

/// @title DestBridge
/// @notice Deployed on Redbelly Testnet. Mints WrappedToken when the relayer reports a Locked
/// event from Sepolia's SourceBridge, and burns WrappedToken + emits an event when a user wants
/// to send value back to Sepolia.
contract DestBridge is Ownable {
    WrappedToken public immutable wrappedToken;
    address public relayer;
    uint256 public nonce;

    mapping(uint256 => bool) public processedMints;

    event Minted(address indexed recipient, uint256 amount, uint256 indexed sourceNonce);
    event Burned(address indexed sender, address indexed recipient, uint256 amount, uint256 indexed nonce);

    modifier onlyRelayer() {
        require(msg.sender == relayer, "DestBridge: caller is not the relayer");
        _;
    }

    constructor(address _wrappedToken, address _relayer) Ownable(msg.sender) {
        require(_wrappedToken != address(0), "DestBridge: wrappedToken is zero address");
        require(_relayer != address(0), "DestBridge: relayer is zero address");
        wrappedToken = WrappedToken(_wrappedToken);
        relayer = _relayer;
    }

    /// @notice Step 3 of the bridge flow ("claim"). Called by the relayer after observing a Locked
    /// event on Sepolia. `sourceNonce` must match SourceBridge's nonce for that lock, which is how
    /// we prevent the relayer (or anyone who compromises it) from minting the same funds twice.
    function mint(address recipient, uint256 amount, uint256 sourceNonce) external onlyRelayer {
        require(!processedMints[sourceNonce], "DestBridge: already processed");
        processedMints[sourceNonce] = true;

        wrappedToken.mint(recipient, amount);

        emit Minted(recipient, amount, sourceNonce);
    }

    /// @notice Lets a user burn wRBTT to initiate a transfer back to Sepolia. The relayer watches
    /// for this event and calls `unlock` on SourceBridge.
    function burn(address recipient, uint256 amount) external {
        require(amount > 0, "DestBridge: amount must be > 0");
        require(recipient != address(0), "DestBridge: recipient is zero address");

        wrappedToken.burnFrom(msg.sender, amount);

        uint256 currentNonce = nonce;
        nonce++;

        emit Burned(msg.sender, recipient, amount, currentNonce);
    }

    function setRelayer(address newRelayer) external onlyOwner {
        require(newRelayer != address(0), "DestBridge: relayer is zero address");
        relayer = newRelayer;
    }
}
