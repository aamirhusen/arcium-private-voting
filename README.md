# 🗳️ Private DAO Voting on Solana

Confidential on-chain governance using [Arcium](https://arcium.com) MPC (Multi-Party Computation).

## The Problem

DAO votes on Solana are fully public. Whales vote first, everyone copies, and governance is broken. Voter coercion and bribery are trivial when votes are visible in real time.

## The Solution

Votes are encrypted client-side and processed by Arcium's MPC cluster — **nobody sees individual votes, not even the nodes processing them.** Only the final tally is revealed.

## How It Works

1. Voter encrypts their vote (1=Yes, 0=No) using X25519 + Rescue cipher
2. Encrypted ciphertext submitted to Solana program
3. Arcium MPC cluster processes the vote without decrypting it
4. Result returned on-chain via callback
5. Double-vote prevention enforced on-chain per wallet

## Features

- ✅ Fully encrypted votes — no one sees your choice during voting
- ✅ Double-vote prevention per wallet
- ✅ Proposal creation with slot-based deadline
- ✅ MPC computation verified on-chain
- ✅ Built on Solana + Anchor + Arcium

## Tech Stack

- **Solana** — on-chain orchestration
- **Anchor 1.0.2** — Solana program framework  
- **Arcium MPC** — confidential computation
- **Arcis (Rust)** — MPC circuit language
- **TypeScript** — client & tests

## Getting Started

### Prerequisites
- Rust 1.89.0
- Solana CLI 2.3.0
- Anchor 1.0.2
- Arcium CLI 0.10.4
- Docker

### Install
```bash
git clone https://github.com/aamirhusen/arcium-private-voting
cd arcium-private-voting
yarn install
```

### Run Tests
```bash
arcium test
```

## B2B Integration

Looking to add private voting to your DAO or protocol? This can be integrated into any Solana-based governance system (Realms, Squads, custom DAOs).

**Contact:** [your contact here]

## License

MIT
