// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @title SourceBridge
/// @notice Deployed on Ethereum Sepolia. Locks TestToken and emits an event that the off-chain
/// relayer watches. The relayer then mints the equivalent WrappedToken on Redbelly Testnet.
///
/// Trust model (be honest about this in the guide): this is a trusted-relayer bridge, the same
/// pattern most bridges start with before adding light clients / multisig / DVN-style verification.
/// The relayer address is the only account allowed to release locked funds back to a user. That's
/// fine for a testnet demo and for teaching bridge architecture, it is NOT how you'd want to run
/// this with real value on mainnet without decentralizing the verification step.
contract SourceBridge is Ownable {
    // The ERC20 token being bridged (TestToken on Sepolia). Immutable: set once at deploy time,
    // can never change, saves gas on every read since it's baked into the contract bytecode.
    IERC20 public immutable token;

    // The address allowed to call unlock(). This is the off-chain relayer's wallet, not a contract.
    address public relayer;

    // Increments by 1 every time lock() is called. Used as a unique ID for each bridge transfer,
    // so the destination chain can track which transfers it has already processed.
    uint256 public nonce;

    // Tracks which destination-chain nonces have already been unlocked here, so the same
    // burn on Redbelly can never be used to drain funds twice on Sepolia.
    mapping(uint256 => bool) public processedUnlocks;

    event Locked(address indexed sender, address indexed recipient, uint256 amount, uint256 indexed nonce);
    event Unlocked(address indexed recipient, uint256 amount, uint256 indexed sourceNonce);

    // Restricts a function so only the relayer's wallet can call it. Used on unlock() because
    // only the relayer should be able to release funds back to a user.
    modifier onlyRelayer() {
        require(msg.sender == relayer, "SourceBridge: caller is not the relayer");
        _;
    }

    constructor(address _token, address _relayer) Ownable(msg.sender) {
        // Guard against accidentally deploying with a zero address, which would brick the contract.
        require(_token != address(0), "SourceBridge: token is zero address");
        require(_relayer != address(0), "SourceBridge: relayer is zero address");
        token = IERC20(_token);
        relayer = _relayer;
    }

    /// @notice Step 2 of the bridge flow ("bridge"). Requires an ERC20 `approve` to this contract first.
    /// @param recipient The address that should receive wRBTT on Redbelly Testnet.
    /// @param amount Amount of TestToken to lock, in wei (18 decimals).
    function lock(address recipient, uint256 amount) external {
        // Reject a no-op call before touching any state or making an external call.
        require(amount > 0, "SourceBridge: amount must be > 0");
        require(recipient != address(0), "SourceBridge: recipient is zero address");

        // Pull the tokens from the caller into this contract. This is the actual "lock" step.
        // Requires the caller to have already called token.approve(sourceBridgeAddress, amount).
        bool ok = token.transferFrom(msg.sender, address(this), amount);
        require(ok, "SourceBridge: transferFrom failed - did you approve() first?");

        // Assign this transfer the current nonce, then increment for the next call.
        // Reading into a local variable first keeps the emitted event correct even though
        // nonce is incremented on the next line.
        uint256 currentNonce = nonce;
        nonce++;

        // This is the signal the off-chain relayer watches for. Everything downstream
        // (minting on Redbelly Testnet) starts from this event.
        emit Locked(msg.sender, recipient, amount, currentNonce);
    }

    /// @notice Called by the relayer to release locked tokens when a user burns wRBTT on Redbelly
    /// to send value back to Sepolia. `destNonce` is the nonce emitted on the Redbelly Burned event,
    /// used here purely to prevent duplicate processing.
    function unlock(address recipient, uint256 amount, uint256 destNonce) external onlyRelayer {
        // Replay protection: if this destination nonce has already been unlocked, stop here.
        // Without this check, a relayer bug or attack could drain the contract by replaying
        // the same burn event multiple times.
        require(!processedUnlocks[destNonce], "SourceBridge: already processed");
        processedUnlocks[destNonce] = true;

        // Release the originally-locked tokens back to the user.
        bool ok = token.transfer(recipient, amount);
        require(ok, "SourceBridge: transfer failed");

        emit Unlocked(recipient, amount, destNonce);
    }

    /// @notice Lets the owner rotate the relayer address (e.g. if the relayer key is compromised).
    function setRelayer(address newRelayer) external onlyOwner {
        require(newRelayer != address(0), "SourceBridge: relayer is zero address");
        relayer = newRelayer;
    }
}
