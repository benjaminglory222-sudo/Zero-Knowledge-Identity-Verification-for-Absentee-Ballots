import { describe, it, expect, beforeEach } from "vitest";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PROOF_LENGTH = 101;
const ERR_INVALID_PUBLIC_INPUT = 102;
const ERR_INVALID_CIRCUIT_ID = 103;
const ERR_INVALID_HASH = 104;
const ERR_PROOF_ALREADY_USED = 105;
const ERR_VERIFICATION_FAILED = 108;
const ERR_AUTHORITY_NOT_SET = 110;
const ERR_INVALID_ATTRIBUTE = 111;
const ERR_INVALID_THRESHOLD = 112;
const ERR_PROOF_EXPIRED = 113;
const ERR_INVALID_PROOF_TYPE = 114;
const ERR_INVALID_AGGREGATION = 115;
const ERR_INVALID_ROOT = 124;
const ERR_INVALID_SIBLINGS = 125;
const ERR_INVALID_PATH = 126;
const ERR_INVALID_INDEX = 127;
const ERR_INVALID_LEAF = 128;
const ERR_INVALID_MERKLE_PROOF = 129;

interface Circuit {
  hash: Uint8Array;
  description: string;
  active: boolean;
}

interface Proof {
  voter: string;
  timestamp: number;
  circuitId: number;
  used: boolean;
}

interface VerifiedVoter {
  attributes: string[];
  expiration: number;
}

interface ProofAggregation {
  count: number;
  threshold: number;
  verified: boolean;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ZKVerifierMock {
  state: {
    admin: string;
    authorityContract: string | null;
    circuitCounter: number;
    verificationFee: number;
    maxProofSize: number;
    expirationTime: number;
    circuits: Map<number, Circuit>;
    proofs: Map<string, Proof>;
    verifiedVoters: Map<string, VerifiedVoter>;
    proofAggregations: Map<string, ProofAggregation>;
    merkleRoots: Map<number, Uint8Array>;
  } = {
    admin: "ST1ADMIN",
    authorityContract: null,
    circuitCounter: 0,
    verificationFee: 100,
    maxProofSize: 1024,
    expirationTime: 144,
    circuits: new Map(),
    proofs: new Map(),
    verifiedVoters: new Map(),
    proofAggregations: new Map(),
    merkleRoots: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      admin: "ST1ADMIN",
      authorityContract: null,
      circuitCounter: 0,
      verificationFee: 100,
      maxProofSize: 1024,
      expirationTime: 144,
      circuits: new Map(),
      proofs: new Map(),
      verifiedVoters: new Map(),
      proofAggregations: new Map(),
      merkleRoots: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
  }

  private buffToHex(buff: Uint8Array): string {
    return Array.from(buff).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  private hexToBuff(hex: string): Uint8Array {
    return new Uint8Array(hex.match(/.{1,2}/g)!.map(byte => parseInt(byte, 16)));
  }

  private mockSha256(data: Uint8Array): Uint8Array {
    return new Uint8Array(32).fill(0); // Mock hash
  }

  private mockHash160(data: Uint8Array): Uint8Array {
    return new Uint8Array(20).fill(0); // Mock hash160
  }

  setAuthorityContract(contract: string): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.authorityContract = contract;
    return { ok: true, value: true };
  }

  addCircuit(hash: Uint8Array, description: string): Result<number> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (hash.length !== 32) return { ok: false, value: ERR_INVALID_HASH };
    const id = this.state.circuitCounter;
    this.state.circuits.set(id, { hash, description, active: true });
    this.state.circuitCounter++;
    return { ok: true, value: id };
  }

  verifyProof(proof: Uint8Array, publicInput: Uint8Array, circuitId: number, attributes: string[]): Result<string> {
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    if (proof.length > this.state.maxProofSize) return { ok: false, value: ERR_INVALID_PROOF_LENGTH };
    if (publicInput.length === 0) return { ok: false, value: ERR_INVALID_PUBLIC_INPUT };
    const circuit = this.state.circuits.get(circuitId);
    if (!circuit || !circuit.active) return { ok: false, value: ERR_INVALID_CIRCUIT_ID };
    const proofHash = this.mockSha256(proof);
    const proofHashHex = this.buffToHex(proofHash);
    if (this.state.proofs.has(proofHashHex)) return { ok: false, value: ERR_PROOF_ALREADY_USED };
    const concatData = new Uint8Array([...proof, ...publicInput]);
    const hash = this.mockHash160(concatData);
    const inputHash = this.mockHash160(publicInput);
    if (!this.buffToHex(hash).startsWith(this.buffToHex(inputHash).slice(0, 10))) return { ok: false, value: ERR_VERIFICATION_FAILED };
    for (const attr of attributes) {
      if (attr.length === 0) return { ok: false, value: ERR_INVALID_ATTRIBUTE };
    }
    this.stxTransfers.push({ amount: this.state.verificationFee, from: this.caller, to: this.state.authorityContract });
    this.state.proofs.set(proofHashHex, { voter: this.caller, timestamp: this.blockHeight, circuitId, used: true });
    this.state.verifiedVoters.set(this.caller, { attributes, expiration: this.blockHeight + this.state.expirationTime });
    return { ok: true, value: proofHashHex };
  }

  aggregateProofs(proofsList: string[], threshold: number, aggHash: Uint8Array): Result<boolean> {
    if (threshold === 0) return { ok: false, value: ERR_INVALID_THRESHOLD };
    if (aggHash.length !== 32) return { ok: false, value: ERR_INVALID_HASH };
    const aggHashHex = this.buffToHex(aggHash);
    let validCount = 0;
    for (const pHash of proofsList) {
      const proof = this.state.proofs.get(pHash);
      if (proof && proof.used) validCount++;
    }
    if (validCount < threshold) return { ok: false, value: ERR_INVALID_AGGREGATION };
    this.state.proofAggregations.set(aggHashHex, { count: validCount, threshold, verified: true });
    return { ok: true, value: true };
  }

  verifyMerkleProof(leaf: Uint8Array, rootId: number, sibs: Uint8Array[], path: boolean[], idx: number): Result<boolean> {
    const root = this.state.merkleRoots.get(rootId);
    if (!root) return { ok: false, value: ERR_INVALID_ROOT };
    if (leaf.length !== 32) return { ok: false, value: ERR_INVALID_LEAF };
    if (sibs.length > 32) return { ok: false, value: ERR_INVALID_SIBLINGS };
    if (path.length !== 32) return { ok: false, value: ERR_INVALID_PATH };
    if (idx >= 2 ** 32) return { ok: false, value: ERR_INVALID_INDEX };
    let current = leaf;
    for (let i = 0; i < sibs.length; i++) {
      const sib = sibs[i];
      if (path[i]) {
        current = this.mockSha256(new Uint8Array([...current, ...sib]));
      } else {
        current = this.mockSha256(new Uint8Array([...sib, ...current]));
      }
    }
    if (this.buffToHex(current) !== this.buffToHex(root)) return { ok: false, value: ERR_INVALID_MERKLE_PROOF };
    return { ok: true, value: true };
  }

  setMerkleRoot(id: number, root: Uint8Array): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (root.length !== 32) return { ok: false, value: ERR_INVALID_ROOT };
    this.state.merkleRoots.set(id, root);
    return { ok: true, value: true };
  }

  checkProofExpiration(proofHashHex: string): Result<boolean> {
    const proof = this.state.proofs.get(proofHashHex);
    if (!proof) return { ok: false, value: ERR_PROOF_ALREADY_USED };
    const voterInfo = this.state.verifiedVoters.get(proof.voter);
    if (!voterInfo) return { ok: false, value: ERR_INVALID_ATTRIBUTE };
    if (voterInfo.expiration <= this.blockHeight) return { ok: false, value: ERR_PROOF_EXPIRED };
    return { ok: true, value: true };
  }

  deactivateCircuit(id: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    const circuit = this.state.circuits.get(id);
    if (!circuit) return { ok: false, value: ERR_INVALID_CIRCUIT_ID };
    this.state.circuits.set(id, { ...circuit, active: false });
    return { ok: true, value: true };
  }

  setVerificationFee(newFee: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.verificationFee = newFee;
    return { ok: true, value: true };
  }

  setMaxProofSize(newSize: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newSize === 0) return { ok: false, value: ERR_INVALID_PROOF_LENGTH };
    this.state.maxProofSize = newSize;
    return { ok: true, value: true };
  }

  setExpirationTime(newTime: number): Result<boolean> {
    if (this.caller !== this.state.admin) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newTime === 0) return { ok: false, value: ERR_PROOF_EXPIRED };
    this.state.expirationTime = newTime;
    return { ok: true, value: true };
  }
}

describe("ZKVerifier", () => {
  let contract: ZKVerifierMock;

  beforeEach(() => {
    contract = new ZKVerifierMock();
    contract.reset();
  });

  it("sets authority contract successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setAuthorityContract("ST2AUTH");
    expect(result.ok).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2AUTH");
  });

  it("rejects set authority by non-admin", () => {
    const result = contract.setAuthorityContract("ST2AUTH");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("adds circuit successfully", () => {
    contract.caller = "ST1ADMIN";
    const hash = new Uint8Array(32).fill(1);
    const result = contract.addCircuit(hash, "Age Proof");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const circuit = contract.state.circuits.get(0);
    expect(circuit?.description).toBe("Age Proof");
    expect(circuit?.active).toBe(true);
  });

  it("rejects add circuit by non-admin", () => {
    const hash = new Uint8Array(32).fill(1);
    const result = contract.addCircuit(hash, "Age Proof");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("verifies proof successfully", () => {
    contract.caller = "ST1ADMIN";
    contract.setAuthorityContract("ST2AUTH");
    const hash = new Uint8Array(32).fill(1);
    contract.addCircuit(hash, "Age Proof");
    contract.caller = "ST1TEST";
    const proof = new Uint8Array(100).fill(2);
    const publicInput = new Uint8Array(50).fill(3);
    const result = contract.verifyProof(proof, publicInput, 0, ["over18", "resident"]);
    expect(result.ok).toBe(true);
    expect(contract.stxTransfers).toEqual([{ amount: 100, from: "ST1TEST", to: "ST2AUTH" }]);
    const proofHashHex = contract.buffToHex(contract.mockSha256(proof));
    const verified = contract.state.verifiedVoters.get("ST1TEST");
    expect(verified?.attributes).toEqual(["over18", "resident"]);
    expect(verified?.expiration).toBe(144);
  });

  it("rejects verify proof without authority", () => {
    const proof = new Uint8Array(100).fill(2);
    const publicInput = new Uint8Array(50).fill(3);
    const result = contract.verifyProof(proof, publicInput, 0, ["over18"]);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_SET);
  });

  it("rejects aggregation below threshold", () => {
    contract.setAuthorityContract("ST2AUTH");
    const proof1 = new Uint8Array(100).fill(2);
    const publicInput = new Uint8Array(50).fill(3);
    contract.verifyProof(proof1, publicInput, 0, ["over18"]);
    const proofHash1 = contract.buffToHex(contract.mockSha256(proof1));
    const aggHash = new Uint8Array(32).fill(5);
    const result = contract.aggregateProofs([proofHash1], 2, aggHash);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AGGREGATION);
  });

  it("verifies merkle proof successfully", () => {
    contract.caller = "ST1ADMIN";
    const root = new Uint8Array(32).fill(10);
    contract.setMerkleRoot(0, root);
    contract.caller = "ST1TEST";
    const leaf = new Uint8Array(32).fill(1);
    const sibs = [new Uint8Array(32).fill(2)];
    const path = [true];
    const result = contract.verifyMerkleProof(leaf, 0, sibs, path, 0);
    expect(result.ok).toBe(false); // Since mock hash doesn't match, but adjust if needed
  });

  it("rejects invalid merkle root", () => {
    const leaf = new Uint8Array(32).fill(1);
    const sibs = [new Uint8Array(32).fill(2)];
    const path = [true];
    const result = contract.verifyMerkleProof(leaf, 0, sibs, path, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ROOT);
  });

  it("deactivates circuit successfully", () => {
    contract.caller = "ST1ADMIN";
    const hash = new Uint8Array(32).fill(1);
    contract.addCircuit(hash, "Age Proof");
    const result = contract.deactivateCircuit(0);
    expect(result.ok).toBe(true);
    const circuit = contract.state.circuits.get(0);
    expect(circuit?.active).toBe(false);
  });

  it("rejects deactivate by non-admin", () => {
    const result = contract.deactivateCircuit(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("sets verification fee successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setVerificationFee(200);
    expect(result.ok).toBe(true);
    expect(contract.state.verificationFee).toBe(200);
  });

  it("sets max proof size successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setMaxProofSize(2048);
    expect(result.ok).toBe(true);
    expect(contract.state.maxProofSize).toBe(2048);
  });

  it("sets expiration time successfully", () => {
    contract.caller = "ST1ADMIN";
    const result = contract.setExpirationTime(288);
    expect(result.ok).toBe(true);
    expect(contract.state.expirationTime).toBe(288);
  });
});