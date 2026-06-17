import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { PrivateVoting } from "../target/types/private_voting";
import { randomBytes } from "crypto";
import {
  awaitComputationFinalization,
  getArciumEnv,
  getCompDefAccOffset,
  getArciumAccountBaseSeed,
  getArciumProgramId,
  getArciumProgram,
  uploadCircuit,
  RescueCipher,
  deserializeLE,
  getMXEPublicKey,
  getMXEAccAddress,
  getMempoolAccAddress,
  getCompDefAccAddress,
  getExecutingPoolAccAddress,
  getComputationAccAddress,
  getClusterAccAddress,
  getLookupTableAddress,
  x25519,
} from "@arcium-hq/client";
import * as fs from "fs";
import * as os from "os";
import { expect } from "chai";

describe("PrivateVoting", () => {
  anchor.setProvider(anchor.AnchorProvider.env());
  const program = anchor.workspace.PrivateVoting as Program<PrivateVoting>;
  const provider = anchor.getProvider();
  const arciumProgram = getArciumProgram(provider as anchor.AnchorProvider);

  type Event = anchor.IdlEvents<(typeof program)["idl"]>;
  const awaitEvent = async <E extends keyof Event>(
    eventName: E,
  ): Promise<Event[E]> => {
    let listenerId: number;
    const event = await new Promise<Event[E]>((res) => {
      listenerId = program.addEventListener(eventName, (event) => {
        res(event);
      });
    });
    await program.removeEventListener(listenerId);
    return event;
  };

  const arciumEnv = getArciumEnv();
  const clusterAccount = getClusterAccAddress(arciumEnv.arciumClusterOffset);

  it("Creates a proposal and casts an encrypted vote", async () => {
    const owner = readKpJson(`${os.homedir()}/.config/solana/id.json`);

    // Step 1: Initialize the cast_vote computation definition
    console.log("Initializing cast_vote computation definition...");
    const initSig = await initCastVoteCompDef(program, owner, arciumProgram, provider);
    console.log("Computation definition initialized:", initSig);

    // Step 2: Create a proposal (100 slots = ~40 seconds on localnet)
    console.log("Creating proposal...");
    const [proposalPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("proposal"), owner.publicKey.toBuffer()],
      program.programId,
    );
    const createSig = await program.methods
      .createProposal("Should we adopt Arcium for private governance?", new anchor.BN(100))
      .accounts({
        payer: owner.publicKey,
        proposal: proposalPDA,
        systemProgram: SystemProgram.programId,
      })
      .signers([owner])
      .rpc({ commitment: "confirmed" });
    console.log("Proposal created:", createSig);

    // Step 3: Fetch MXE public key for encryption
    const mxePublicKey = await getMXEPublicKeyWithRetry(
      provider as anchor.AnchorProvider,
      program.programId,
    );
    console.log("MXE pubkey:", mxePublicKey);

    // Step 4: Encrypt the vote (1 = Yes)
    const privateKey = x25519.utils.randomSecretKey();
    const publicKey = x25519.getPublicKey(privateKey);
    const sharedSecret = x25519.getSharedSecret(privateKey, mxePublicKey);
    const cipher = new RescueCipher(sharedSecret);

    const vote = BigInt(1); // 1 = Yes, 0 = No
    const nonce = randomBytes(16);
    const ciphertext = cipher.encrypt([vote], nonce);

    console.log("Vote encrypted (1 = Yes). Submitting...");

    // Step 5: Submit the encrypted vote
    const computationOffset = new anchor.BN(randomBytes(8), "hex");
    const [voterRecordPDA] = PublicKey.findProgramAddressSync(
      [Buffer.from("voter"), owner.publicKey.toBuffer()],
      program.programId,
    );

    const voteEventPromise = awaitEvent("voteCastEvent");

    const queueSig = await program.methods
      .castVote(
        computationOffset,
        Array.from(ciphertext[0]),
        Array.from(publicKey),
        new anchor.BN(deserializeLE(nonce).toString()),
      )
      .accountsPartial({
        payer: owner.publicKey,
        voterRecord: voterRecordPDA,
        proposal: proposalPDA,
        proposalAuthority: owner.publicKey,
        computationAccount: getComputationAccAddress(
          arciumEnv.arciumClusterOffset,
          computationOffset,
        ),
        clusterAccount,
        mxeAccount: getMXEAccAddress(program.programId),
        mempoolAccount: getMempoolAccAddress(arciumEnv.arciumClusterOffset),
        executingPool: getExecutingPoolAccAddress(arciumEnv.arciumClusterOffset),
        compDefAccount: getCompDefAccAddress(
          program.programId,
          Buffer.from(getCompDefAccOffset("cast_vote")).readUInt32LE(),
        ),
      })
      .signers([owner])
      .rpc({ skipPreflight: true, commitment: "confirmed" });
    console.log("Vote queued:", queueSig);

    // Step 6: Wait for MPC to process
    const finalizeSig = await awaitComputationFinalization(
      provider as anchor.AnchorProvider,
      computationOffset,
      program.programId,
      "confirmed",
    );
    console.log("MPC finalized:", finalizeSig);

    // Step 7: Decrypt and verify the result
    const voteEvent = await voteEventPromise;
    const decrypted = cipher.decrypt([voteEvent.voteCiphertext], new Uint8Array(voteEvent.nonce))[0];
    console.log("Decrypted vote value:", decrypted.toString());
    expect(decrypted).to.equal(vote);
    console.log("✅ Vote cast and verified privately!");
  });

  async function initCastVoteCompDef(
    program: Program<PrivateVoting>,
    owner: anchor.web3.Keypair,
    arciumProgram: anchor.Program,
    provider: anchor.Provider,
  ): Promise<string> {
    const baseSeedCompDefAcc = getArciumAccountBaseSeed("ComputationDefinitionAccount");
    const offset = getCompDefAccOffset("cast_vote");

    const compDefPDA = PublicKey.findProgramAddressSync(
      [baseSeedCompDefAcc, program.programId.toBuffer(), offset],
      getArciumProgramId(),
    )[0];

    console.log("CompDef PDA:", compDefPDA.toBase58());

    const mxeAccount = getMXEAccAddress(program.programId);
    const mxeAcc = await arciumProgram.account.mxeAccount.fetch(mxeAccount);
    const lutAddress = getLookupTableAddress(program.programId, mxeAcc.lutOffsetSlot);

    const sig = await program.methods
      .initCastVoteCompDef()
      .accounts({
        compDefAccount: compDefPDA,
        payer: owner.publicKey,
        mxeAccount,
        addressLookupTable: lutAddress,
      })
      .signers([owner])
      .rpc({ commitment: "confirmed" });

    const rawCircuit = fs.readFileSync("build/cast_vote.arcis");
    await uploadCircuit(
      provider as anchor.AnchorProvider,
      "cast_vote",
      program.programId,
      rawCircuit,
      true,
      500,
      { skipPreflight: true, preflightCommitment: "confirmed", commitment: "confirmed" },
    );

    return sig;
  }
});

async function getMXEPublicKeyWithRetry(
  provider: anchor.AnchorProvider,
  programId: PublicKey,
  maxRetries = 20,
  retryDelayMs = 500,
): Promise<Uint8Array> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const key = await getMXEPublicKey(provider, programId);
      if (key) return key;
    } catch (e) {
      console.log(`Attempt ${attempt} failed:`, e);
    }
    if (attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }
  throw new Error(`Failed to fetch MXE public key after ${maxRetries} attempts`);
}

function readKpJson(path: string): anchor.web3.Keypair {
  const file = fs.readFileSync(path);
  return anchor.web3.Keypair.fromSecretKey(new Uint8Array(JSON.parse(file.toString())));
}
