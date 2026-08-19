# How to Bridge Tokens from Ethereum Sepolia to Redbelly Testnet (Full Working Guide + Code)

If you've tried to find a bridge that supports Redbelly Testnet, you've probably noticed something: the big names, LayerZero, Axelar, Wormhole, don't have testnet deployments there yet. LayerZero is live on Redbelly *Mainnet*, connecting it to 150+ chains, but that infrastructure hasn't reached the testnet.

So I built one. This is a full walkthrough of a working lock-and-mint bridge between Ethereum Sepolia and Redbelly Testnet, real contracts, a real relayer, real testnet transactions, plus what I found researching the existing bridge landscape along the way.

## The research, first

Before writing a line of Solidity, I checked what actually exists:

- **LayerZero**: live on Redbelly Mainnet. Not in their testnet deployment list.
- **Axelar, Wormhole, Connext**: no evidence of a Redbelly Testnet deployment in any of their public docs or contract address lists.
- **thirdweb**: offers a bridge UI to Redbelly Testnet, but it's a liquidity-routing aggregator, not a protocol with its own message-verification layer you can build on top of.

Worth knowing if you're coming from an older brief: Polygon Mumbai, sometimes still referenced as a testnet pairing option, was deprecated a while back in favor of Polygon Amoy. If a guide has you bridging to/from Mumbai, it's out of date. Same goes for Redbelly's own testnet RPC, the commonly cited rpc-testnet.redbelly.network doesn't resolve anymore. The current one is governors.testnet.redbelly.network.

## What "bridging" actually means, mechanically

Every bridge, no matter how sophisticated, does three things:

1. **Lock or burn** the asset on the source chain
2. **Verify** that really happened (this is the hard, interesting part, it's where LayerZero, Wormhole, and Axelar all differ from each other)
3. **Mint or unlock** the equivalent asset on the destination chain

The version I built uses the simplest possible verification: a single off-chain relayer that watches for lock events and submits mints. It's not decentralized, and I'm upfront about that in the repo, but it's the same foundational pattern every bridge is built on before adding a trust-minimizing verification layer on top.

## The architecture

```
Sepolia                          Redbelly Testnet
┌─────────────┐                  ┌─────────────┐
│ TestToken   │                  │ WrappedToken│
│      ↓ lock │                  │      ↑ mint │
│ SourceBridge│──── relayer ────▶│ DestBridge  │
│      ↑ unlock                  │      ↓ burn │
└─────────────┘◀──── relayer ────└─────────────┘
```

Every lock and burn carries a sequential nonce. The receiving contract tracks which nonces it's already processed, so a relayer can't (accidentally or maliciously) mint the same funds twice. That replay protection is table stakes for any bridge design.

## Try it yourself

Full contracts, deploy scripts, and the relayer are in the repo: https://github.com/tycayomide/redbelly-testnet-bridge

```bash
git clone https://github.com/tycayomide/redbelly-testnet-bridge
cd redbelly-testnet-bridge
npm install
npm run compile        # verify contracts compile, no network needed
npm run test:local     # full lock->mint->burn->unlock cycle on a local EVM
```

From there, funding a burner wallet with Sepolia ETH and Redbelly Testnet RBNT (free from their faucets) gets you to a real cross-chain transaction in under an hour, with one catch, below.

## The catch nobody warns you about

Every wallet needs identity verification through Redbelly's Access dApp before it can send any transaction on Testnet, a passport check plus a biometric liveness check through an accredited issuer. Skip this and every deploy fails with "Sender not authorised to write transactions," no matter how much RBNT is in your wallet or how correct your code is.

The part that cost me real time: Mainnet and Testnet approvals are separate. Verifying for one doesn't cover the other. If you've already got Mainnet access from other work, you still need to explicitly approve Testnet too.

## Real proof, with screenshots

Sepolia lock transaction, `0xdec938cd1a8817b70043077c93285b33da780872c3d96b4acc18ed646e114acb`:

![Sepolia lock transaction showing Status: Success](screenshots/sepolia-lock-tx.png)

Verify it yourself: https://sepolia.etherscan.io/tx/0xdec938cd1a8817b70043077c93285b33da780872c3d96b4acc18ed646e114acb

Redbelly Testnet mint transaction, `0xc0dccd38360b8313a7256ce256c3b59d9ad7b382940c49f798f78fcc791ea336`:

![Redbelly Testnet mint transaction showing Status: Success, 10 wRBTT minted](screenshots/redbelly-mint-tx.png)

Verify it yourself: https://redbelly.testnet.routescan.io/tx/0xc0dccd38360b8313a7256ce256c3b59d9ad7b382940c49f798f78fcc791ea336

Both transactions show Status: Success. The Redbelly-side transaction shows 10 wRBTT minted from the zero address to the recipient wallet, exactly what a mint looks like on-chain.

## What I'd want you to take away

If you're building on Redbelly and need cross-chain liquidity today, don't wait on a third-party bridge to add testnet support, a minimal lock-and-mint bridge like this one gets you a working integration path now, and it's a straightforward migration to a decentralized verifier network later if/when one launches on Redbelly Testnet. Just budget time for the identity verification step, it's the real first hurdle, not the code.

Full technical guide with gas benchmarks and a 9-item troubleshooting section: https://github.com/tycayomide/redbelly-testnet-bridge/blob/main/TECHNICAL_GUIDE.md

Built for Redbelly DAO Task TASK-08.
