#!/usr/bin/env python3
"""PayoutFirst P3 - one modular recipient account on Stellar testnet.

What this builds and proves, all on testnet:

  1. A recipient smart account contract (contracts/account) that is a custom account: its
     __check_auth verifies a WebAuthn/passkey P-256 assertion over the authorization payload.
  2. Policy inside the account, enforced on chain: a destination allowlist and a per-period
     amount limit whose spent counter resets on ledger time.
  3. Claims go through the account's own function, the only thing that may call the escrow's
     claim_to. The account checks the payout address and the payout id before it calls.
  4. A relayer pays the fee; the account holds no XLM and signs nothing but the auth entry.

Rejected cases are submitted for real, not just simulated, so the ledger carries a FAILED
transaction whose diagnostic events name the contract error.

Usage:
  python3 scripts/p3_account.py            # full run, resumable through keys/p3-keys.json
  python3 scripts/p3_account.py --deploy   # (re)deploy the account contract and stop
"""

import base64
import hashlib
import json
import os
import secrets
import sys
import time
import urllib.request

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric import utils as ecutils
from stellar_sdk import (Address, Asset, ChangeTrust, Keypair, Network, Payment, Server,
                          StrKey, TransactionBuilder)
from stellar_sdk import xdr as X
from stellar_sdk import scval as sc
from stellar_sdk import auth as sauth
from stellar_sdk.operation import InvokeHostFunction
from stellar_sdk.soroban_server import SorobanServer

RPC = "https://soroban-testnet.stellar.org"
HORIZON = "https://horizon-testnet.stellar.org"
FRIENDBOT = "https://friendbot.stellar.org"
NPASS = Network.TESTNET_NETWORK_PASSPHRASE

ESCROW = "CCABWK247IQSIXEEJBSMEDJLPKFNETUJURLO42ZEXFRFRY5XIA3WWV5P"
TREASURY = "GASUJ6FHEZWI24MSBULAC4FG7IBFWYPN5YW653QGPT4NLYKLACBQQ2TL"
# The SAC the escrow cases already used.
TOKEN = "CCH2TQ6LFJ4LLXXC6VRSB2ASABWJP5DE5BEPBTJPR6ZDHHA3L3N77PM3"

ORIGIN = "https://payoutfirst.pages.dev"
RP_ID = "payoutfirst.pages.dev"

LIMIT = 250_0000000  # 250.00 per period
PERIOD_LEN = 120  # seconds of ledger time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
KEYS_PATH = os.path.join(ROOT, "keys", "p3-keys.json")
EVIDENCE_PATH = os.path.join(ROOT, "evidence", "auth-accounts.json")
WASM = os.path.join(ROOT, "contracts", "account", "target", "wasm32v1-none",
                    "release", "payoutfirst_account.wasm")

server = SorobanServer(RPC)

ERROR_NAMES = {
    1: "AlreadyInitialized", 2: "NotInitialized", 3: "DestinationNotAllowed",
    4: "PeriodLimitExceeded", 5: "BadClientData", 6: "BadChallenge", 7: "RpIdMismatch",
    8: "BadAuthenticatorData", 9: "UnsupportedContext", 10: "BadPeriod",
    11: "BadTransferArgs",
}


# ----------------------------------------------------------------- small helpers

def now_iso():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def http_json(url, data=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, headers={"User-Agent": "Mozilla/5.0",
                                                          "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as fh:
        return json.load(fh)


def fund(pubkey):
    try:
        http_json("%s?addr=%s" % (FRIENDBOT, pubkey))
    except Exception:
        pass


def load_json(path, default):
    if os.path.exists(path):
        with open(path) as fh:
            return json.load(fh)
    return default


def save_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        json.dump(data, fh, indent=2)


def xlm_balance(pubkey):
    try:
        data = http_json("%s/accounts/%s" % (HORIZON, pubkey))
        for line in data["balances"]:
            if line.get("asset_type") == "native":
                return line["balance"]
    except Exception:
        return None
    return None


# contract-type scvals, built directly from XDR so no helper guessing
def A(addr):
    return X.SCVal(X.SCValType.SCV_ADDRESS, address=Address(addr).to_xdr_sc_address())


def I128(v):
    return X.SCVal(X.SCValType.SCV_I128, i128=X.Int128Parts(
        hi=X.Int64(v >> 64), lo=X.Uint64(v & 0xFFFFFFFFFFFFFFFF)))


def U32(v):
    return X.SCVal(X.SCValType.SCV_U32, u32=X.Uint32(v))


def U64(v):
    return X.SCVal(X.SCValType.SCV_U64, u64=X.Uint64(v))


def SYM(s):
    return X.SCVal(X.SCValType.SCV_SYMBOL, sym=X.SCSymbol(s.encode()))


def BYTES(b):
    return X.SCVal(X.SCValType.SCV_BYTES, bytes=X.SCBytes(bytes(b)))


def STRUCT(values):
    """A contracttype struct: a map with symbol keys, sorted."""
    entries = [X.SCMapEntry(key=SYM(k), val=v) for k, v in sorted(values.items())]
    return X.SCVal(X.SCValType.SCV_MAP, map=X.SCMap(entries))


def VEC(items):
    return X.SCVal(X.SCValType.SCV_VEC, vec=X.SCVec(list(items)))


def muxed_contract(contract_id, muxed_id):
    """The W... payout address: a contract address plus a payout id."""
    addr = X.SCAddress(
        X.SCAddressType.SC_ADDRESS_TYPE_MUXED_CONTRACT,
        muxed_contract=X.MuxedContract(
            id=X.Uint64(muxed_id),
            contract_id=X.ContractID(X.Hash(StrKey.decode_contract(contract_id))),
        ),
    )
    return X.SCVal(X.SCValType.SCV_ADDRESS, address=addr)


# ----------------------------------------------------------------- passkey

class Passkey:
    """A P-256 credential standing in for a platform passkey."""

    def __init__(self, private_key, credential_id):
        self.private_key = private_key
        self.credential_id = credential_id

    @classmethod
    def create(cls):
        return cls(ec.generate_private_key(ec.SECP256R1()),
                   base64.urlsafe_b64encode(secrets.token_bytes(16)).decode().rstrip("="))

    @classmethod
    def from_pem(cls, pem, credential_id):
        return cls(serialization.load_pem_private_key(pem.encode(), password=None), credential_id)

    def to_pem(self):
        return self.private_key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption()).decode()

    def public_key_uncompressed(self):
        n = self.private_key.public_key().public_numbers()
        return b"\x04" + n.x.to_bytes(32, "big") + n.y.to_bytes(32, "big")

    def assertion(self, payload_hash):
        """The WebAuthn assertion a passkey produces over this challenge."""
        challenge = base64.urlsafe_b64encode(payload_hash).decode().rstrip("=")
        client_data = json.dumps(
            {"type": "webauthn.get", "challenge": challenge, "origin": ORIGIN, "crossOrigin": False},
            separators=(",", ":")).encode()
        auth_data = hashlib.sha256(RP_ID.encode()).digest() + bytes([0x05]) + (0).to_bytes(4, "big")
        digest = hashlib.sha256(auth_data + hashlib.sha256(client_data).digest()).digest()
        der = self.private_key.sign(digest, ec.ECDSA(ecutils.Prehashed(hashes.SHA256())))
        r, s = ecutils.decode_dss_signature(der)
        # Soroban's secp256r1_verify rejects high-S signatures; ECDSA accepts either, so
        # normalise to the low-S form before sending.
        half = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551 // 2
        if s > half:
            s = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551 - s
        return STRUCT({
            "authenticator_data": BYTES(auth_data),
            "client_data_json": BYTES(client_data),
            "signature": BYTES(r.to_bytes(32, "big") + s.to_bytes(32, "big")),
        })

    def signer(self):
        def sign(preimage):
            return self.assertion(sauth.authorization_payload_hash(preimage))
        return sign


def auth_entry_for(account_id, invoked_contract, fn_name, args, passkey, valid_until):
    """An auth entry owned by the account, authorising a call to another contract."""
    invocation = X.SorobanAuthorizedInvocation(
        function=X.SorobanAuthorizedFunction(
            X.SorobanAuthorizedFunctionType.SOROBAN_AUTHORIZED_FUNCTION_TYPE_CONTRACT_FN,
            contract_fn=X.InvokeContractArgs(
                contract_address=Address(invoked_contract).to_xdr_sc_address(),
                function_name=X.SCSymbol(fn_name.encode()),
                args=list(args),
            )),
        sub_invocations=[],
    )
    entry = X.SorobanAuthorizationEntry(
        credentials=X.SorobanCredentials(
            X.SorobanCredentialsType.SOROBAN_CREDENTIALS_ADDRESS,
            address=X.SorobanAddressCredentials(
                address=Address(account_id).to_xdr_sc_address(),
                nonce=X.Int64(secrets.randbits(63)),
                signature_expiration_ledger=X.Uint32(0),
                signature=X.SCVal(X.SCValType.SCV_VOID),
            )),
        root_invocation=invocation,
    )
    return sauth.authorize_entry(entry, signer=passkey.signer(),
                                 valid_until_ledger_sequence=valid_until,
                                 network_passphrase=NPASS, for_address=account_id)


# ----------------------------------------------------------------- transactions

def contract_op(contract_id, fn_name, args):
    return InvokeHostFunction(host_function=X.HostFunction(
        X.HostFunctionType.HOST_FUNCTION_TYPE_INVOKE_CONTRACT,
        invoke_contract=X.InvokeContractArgs(
            contract_address=Address(contract_id).to_xdr_sc_address(),
            function_name=X.SCSymbol(fn_name.encode()),
            args=list(args),
        )))


def sim_retval(sim):
    try:
        return X.SCVal.from_xdr(sim.results[0].xdr)
    except Exception:
        return None


def send(ops, signer_kp, auths=None, reuse=None, label="", expect="success"):
    """Build, simulate, sign, submit one or more operations and record how it ended.

    ops:   one operation, or a list of them, submitted in order in one transaction.
    auths: one list of auth entries per operation (or None).
    reuse: {"soroban_data", "fee"} from an earlier prepared transaction, so a call the
           simulation rejects still reaches the ledger and fails there.
    """
    if not isinstance(ops, (list, tuple)):
        ops = [ops]
    account = server.load_account(signer_kp.public_key)
    builder = TransactionBuilder(account, base_fee=1000, network_passphrase=NPASS)
    for op in ops:
        builder.append_operation(op)
    tx = builder.set_timeout(60).build()
    if auths:
        for index, entries in enumerate(auths):
            if entries:
                tx.transaction.operations[index].auth = list(entries)

    out = {"label": label, "expected": expect, "at": now_iso()}
    if reuse is None:
        sim = server.simulate_transaction(tx)
        out["simulation_error"] = str(sim.error) if getattr(sim, "error", None) else None
        out["sim_retval"] = sim_retval(sim)
        if out["simulation_error"]:
            out.update(contract_error_from_events(getattr(sim, "events", None)))
            return out
        tx = server.prepare_transaction(tx)
        out["prepared"] = {"soroban_data": tx.transaction.soroban_data,
                           "fee": tx.transaction.fee}
    else:
        tx.transaction.soroban_data = reuse["soroban_data"]
        tx.transaction.fee = reuse["fee"]

    tx.sign(signer_kp)
    out["tx_hash"] = tx.hash_hex()
    resp = server.send_transaction(tx)
    if str(getattr(resp, "status", "")).lower().endswith("error"):
        out["send_error"] = str(getattr(resp, "error_result_xdr", resp))
        return out
    result = server.poll_transaction(resp.hash)
    out["status"] = str(result.status)
    out["ledger"] = getattr(result, "ledger", None)
    out["explorer"] = "https://stellar.expert/explorer/testnet/tx/%s" % out["tx_hash"]
    if not out["status"].lower().endswith("success"):
        out.update(contract_error(result))
    return out


def contract_error_from_events(events):
    """The contract error carried by a failed call, from its diagnostic events."""
    for raw in (events or []):
        try:
            ev = X.DiagnosticEvent.from_xdr(raw)
            v0 = ev.event.body.v0
            candidates = []
            for t in list(v0.topics or []):
                if t.type == X.SCValType.SCV_ERROR:
                    candidates.append(t.error)
            data = v0.data
            if data is not None:
                if data.type == X.SCValType.SCV_ERROR:
                    candidates.append(data.error)
                elif data.type == X.SCValType.SCV_VEC:
                    for item in data.vec.sc_vec:
                        if item.type == X.SCValType.SCV_ERROR:
                            candidates.append(item.error)
            for err in candidates:
                if str(err.type).endswith("SCE_CONTRACT") and err.contract_code is not None:
                    code = err.contract_code.uint32
                    return {"contract_error": code,
                            "contract_error_name": ERROR_NAMES.get(code, "unknown")}
        except Exception:
            continue
    return {}


def contract_error(result):
    events = getattr(result, "diagnostic_events_xdr", None) or getattr(result, "diagnostic_events", None)
    return contract_error_from_events(events)


# ----------------------------------------------------------------- setup steps

def setup_keys(state, fresh):
    for name in ("relayer", "sender", "issuer", "dest_allowed", "dest_blocked"):
        if fresh or name not in state:
            kp = Keypair.random()
            state[name] = {"public": kp.public_key, "secret": kp.secret}
    if fresh or "passkey" not in state:
        pk = Passkey.create()
        state["passkey"] = {"pem": pk.to_pem(), "credential_id": pk.credential_id}
    save_json(KEYS_PATH, state)
    return {n: Keypair.from_secret(state[n]["secret"])
            for n in ("relayer", "sender", "issuer", "dest_allowed", "dest_blocked")}


def deploy_account(keys, state):
    """Upload the wasm, deploy the account contract, and init it with the passkey."""
    wasm = open(WASM, "rb").read()
    up = send(InvokeHostFunction(host_function=X.HostFunction(
        X.HostFunctionType.HOST_FUNCTION_TYPE_UPLOAD_CONTRACT_WASM, wasm=wasm)),
        keys["relayer"], label="upload account wasm")
    print(json.dumps({k: up.get(k) for k in ("label", "tx_hash", "status", "simulation_error")}))
    wasm_hash = sc.to_native(up["sim_retval"])
    state["wasm_hash"] = wasm_hash.hex()

    preimage = X.ContractIDPreimage(
        X.ContractIDPreimageType.CONTRACT_ID_PREIMAGE_FROM_ADDRESS,
        from_address=X.ContractIDPreimageFromAddress(
            address=Address(keys["relayer"].public_key).to_xdr_sc_address(),
            salt=X.Uint256(secrets.token_bytes(32))))
    op = InvokeHostFunction(host_function=X.HostFunction(
        X.HostFunctionType.HOST_FUNCTION_TYPE_CREATE_CONTRACT,
        create_contract=X.CreateContractArgs(
            contract_id_preimage=preimage,
            executable=X.ContractExecutable(
                X.ContractExecutableType.CONTRACT_EXECUTABLE_WASM,
                wasm_hash=X.Hash(wasm_hash)))))
    dep = send(op, keys["relayer"], label="deploy account contract")
    print(json.dumps({k: dep.get(k) for k in ("label", "tx_hash", "status", "simulation_error")}))
    addr = sc.to_native(dep["sim_retval"])
    account_id = addr.address if hasattr(addr, "address") else str(addr)
    state["account_contract"] = account_id
    state["deploy_tx"] = dep.get("tx_hash")
    save_json(KEYS_PATH, state)

    passkey = Passkey.from_pem(state["passkey"]["pem"], state["passkey"]["credential_id"])
    init_args = [
        BYTES(passkey.public_key_uncompressed()),
        BYTES(hashlib.sha256(RP_ID.encode()).digest()),
        BYTES(ORIGIN.encode()),
        A(ESCROW),
        A(state["token"]),
        VEC([A(keys["dest_allowed"].public_key)]),
        I128(LIMIT),
        U64(PERIOD_LEN),
    ]
    ini = send(contract_op(account_id, "init", init_args), keys["relayer"], label="init account")
    print(json.dumps({k: ini.get(k) for k in ("label", "tx_hash", "status", "simulation_error")}))
    state["init_tx"] = ini.get("tx_hash")
    save_json(KEYS_PATH, state)
    return account_id


# ----------------------------------------------------------------- token, locks, cases

def muxed_scval(dest, muxed_id):
    """A payout address: the destination address plus the payout id, as an M.../W... address."""
    if dest.startswith("C"):
        addr = X.SCAddress(
            X.SCAddressType.SC_ADDRESS_TYPE_MUXED_CONTRACT,
            muxed_contract=X.MuxedContract(
                id=X.Uint64(muxed_id),
                contract_id=X.ContractID(X.Hash(StrKey.decode_contract(dest)))))
    else:
        addr = X.SCAddress(
            X.SCAddressType.SC_ADDRESS_TYPE_MUXED_ACCOUNT,
            muxed_account=X.MuxedEd25519Account(
                id=X.Uint64(muxed_id),
                ed25519=X.Uint256(StrKey.decode_ed25519_public_key(dest))))
    return X.SCVal(X.SCValType.SCV_ADDRESS, address=addr)


def classic(kp, ops):
    """Submit classic operations (trustlines, payments) through Horizon."""
    srv = Server(HORIZON)
    acct = srv.load_account(kp.public_key)
    tb = TransactionBuilder(acct, base_fee=10000, network_passphrase=NPASS).set_timeout(120)
    for op in ops:
        tb.append_operation(op)
    tx = tb.build()
    tx.sign(kp)
    resp = srv.submit_transaction(tx)
    return resp["hash"]


SOURCE = {"public": None}


def sac_balance(token, holder):
    """Balance of a token contract for an address, read from the token itself."""
    try:
        account = server.load_account(SOURCE["public"])
    except Exception:
        return None
    op = contract_op(token, "balance", [A(holder)])
    tx = (TransactionBuilder(account, base_fee=1000, network_passphrase=NPASS)
          .append_operation(op).set_timeout(60).build())
    sim = server.simulate_transaction(tx)
    if getattr(sim, "error", None):
        return None
    val = sim_retval(sim)
    return sc.to_native(val) if val is not None else None


def ensure_token(keys, state, evidence):
    """The escrow's own token. A self-issued asset cannot work here: the escrow pays its fee to
    the treasury, and the treasury has no trustline for anything but the asset it already uses."""
    token = TOKEN
    bal = sac_balance(token, keys["sender"].public_key)
    evidence["token"] = {
        "contract": token,
        "kind": "the token the escrow cases already used",
        "issuer": "GAXV423REMYNXMMT4RAZYRPE3MRBALCPOL24SHBDNXW2POCPXINMR7ZC",
        "sender_balance": str(bal),
    }
    if not bal:
        raise SystemExit("sender has no balance in the escrow token yet (trustline is in place); "
                         "waiting for the issuer to send funds")
    state["token"] = token
    save_json(KEYS_PATH, state)
    return token


def lock_payment(keys, state, token, amount, tag):
    """Lock one payment from the sender to the account, payable in full to it."""
    account_id = state["account_contract"]
    legs = VEC([STRUCT({"bps": U32(10000), "to": A(account_id)})])
    args = [
        A(keys["sender"].public_key), A(account_id), A(token),
        I128(amount), I128(amount), SYM("bank"),
        BYTES(hashlib.sha256(("payoutfirst-p3-" + tag).encode()).digest()),
        U64(int(time.time()) + 7200), legs,
    ]
    out = send(contract_op(ESCROW, "lock", args), keys["sender"], label="lock %s" % tag)
    pid = None
    if out.get("sim_retval") is not None:
        pid = sc.to_native(out["sim_retval"])
    return pid, out


def claim_in(keys, state, passkey, pid, label):
    """Step 1: the escrow pays the account. The passkey authorises the claim."""
    account_id = state["account_contract"]
    args = [U64(pid), muxed_scval(account_id, pid)]
    entry = auth_entry_for(account_id, ESCROW, "claim_to", args, passkey,
                           server.get_latest_ledger().sequence + 100)
    return send(contract_op(ESCROW, "claim_to", args), keys["relayer"],
                auths=[[entry]], label=label)


def payout_out(keys, state, passkey, pid, dest, amount, label, reuse=None):
    """Step 2: the account pays the destination. This is where the policy is enforced."""
    account_id = state["account_contract"]
    args = [A(account_id), muxed_scval(dest, pid), I128(amount)]
    entry = auth_entry_for(account_id, state["token"], "transfer", args, passkey,
                           server.get_latest_ledger().sequence + 100)
    return send(contract_op(state["token"], "transfer", args), keys["relayer"],
                auths=[[entry]], reuse=reuse, label=label)


def run_cases(keys, state, evidence):
    account_id = state["account_contract"]
    passkey = Passkey.from_pem(state["passkey"]["pem"], state["passkey"]["credential_id"])
    token = state["token"]
    evidence["token_balance_sender"] = str(sac_balance(token, keys["sender"].public_key))

    cases = evidence["cases"]

    def add(name, out, extra=None):
        entry = {"case": name, "at": now_iso(), "tx_hash": out.get("tx_hash"),
                 "explorer": ("https://stellar.expert/explorer/testnet/tx/%s" % out["tx_hash"])
                 if out.get("tx_hash") else None,
                 "ledger": out.get("ledger"), "status": out.get("status")}
        if out.get("simulation_error"):
            entry["simulation_error"] = out["simulation_error"][:400]
        if extra:
            entry.update(extra)
        cases.append(entry)
        save_json(EVIDENCE_PATH, evidence)
        print(json.dumps(entry, indent=2))
        return out

    # three payments to claim from: one for the passkey claim, one for the allowlist refusal,
    # one for the period-limit refusal, and one more for the zero-XLM relayer claim.
    pid_ok, lock1 = lock_payment(keys, state, token, 60_0000000, "passkey-claim")
    pid_blocked, lock2 = lock_payment(keys, state, token, 50_0000000, "allowlist")
    pid_limit, lock3 = lock_payment(keys, state, token, 200_0000000, "period-limit")
    pid_zero, lock4 = lock_payment(keys, state, token, 30_0000000, "zero-xlm")
    evidence["payments"] = {"passkey_claim": pid_ok, "allowlist": pid_blocked,
                            "period_limit": pid_limit, "zero_xlm": pid_zero}
    evidence["lock_txs"] = {k: v.get("tx_hash") for k, v in
                            (("passkey_claim", lock1), ("allowlist", lock2),
                             ("period_limit", lock3), ("zero_xlm", lock4))}
    save_json(EVIDENCE_PATH, evidence)

    # 1. the passkey authorises the claim, then the payout to an allowlisted destination
    ok_in = claim_in(keys, state, passkey, pid_ok, "claim in with passkey")
    add("claim in accepted with a passkey signature", ok_in,
        {"expected": "accepted", "payment_id": pid_ok, "step": "escrow pays the account"})
    ok = payout_out(keys, state, passkey, pid_ok, keys["dest_allowed"].public_key,
                    60_0000000, "payout to an allowlisted destination")
    add("payout accepted, destination allowlisted and inside the period limit", ok,
        {"expected": "accepted", "destination": keys["dest_allowed"].public_key,
         "amount": 60_0000000, "payment_id": pid_ok})
    reuse = ok.get("prepared") or ok_in.get("prepared")

    # 2. a destination that is not on the allowlist: submitted for real, fails on chain
    blocked = payout_out(keys, state, passkey, pid_blocked, keys["dest_blocked"].public_key,
                         50_0000000, "payout outside the allowlist", reuse=reuse)
    add("payout refused, destination outside the allowlist", blocked,
        {"expected": "contract error 3 DestinationNotAllowed",
         "destination": keys["dest_blocked"].public_key, "payment_id": pid_blocked})

    # 3. over the period limit: 60 already spent, this one is 200, the limit is 250
    limit = payout_out(keys, state, passkey, pid_limit, keys["dest_allowed"].public_key,
                       200_0000000, "payout over the period limit", reuse=reuse)
    add("payout refused, over the period limit", limit,
        {"expected": "contract error 4 PeriodLimitExceeded",
         "spent_so_far": 60_0000000, "payment_id": pid_limit})

    # 4. a payout from an account with no XLM, fee paid by the relayer
    relayer_before = xlm_balance(keys["relayer"].public_key)
    account_before = xlm_balance(account_id)
    zero_in = claim_in(keys, state, passkey, pid_zero, "claim in from a zero-XLM account")
    zero = payout_out(keys, state, passkey, pid_zero, keys["dest_allowed"].public_key,
                      30_0000000, "payout from a zero-XLM account, relayer pays")
    add("payout from an account with no XLM, fee paid by the relayer", zero,
        {"expected": "accepted", "payment_id": pid_zero,
         "claim_in_tx": zero_in.get("tx_hash"),
         "account_xlm_before": account_before,
         "account_xlm_after": xlm_balance(account_id),
         "relayer_xlm_before": relayer_before,
         "relayer_xlm_after": xlm_balance(keys["relayer"].public_key)})

    save_json(EVIDENCE_PATH, evidence)
    print("wrote", EVIDENCE_PATH)


def main():
    fresh = "--from-scratch" in sys.argv
    state = load_json(KEYS_PATH, {})
    keys = setup_keys(state, fresh)
    SOURCE["public"] = keys["relayer"].public_key

    evidence = {
        "network": "testnet",
        "recorded_at": now_iso(),
        "escrow_contract": ESCROW,
        "treasury": TREASURY,
        "token_contract": TOKEN,
        "origin": ORIGIN,
        "rp_id": RP_ID,
        "policy": {"allowlist": [keys["dest_allowed"].public_key],
                   "limit": LIMIT, "period_seconds": PERIOD_LEN,
                   "reset_clock": "env.ledger().timestamp()"},
        "accounts": {n: kp.public_key for n, kp in keys.items()},
        "cases": [],
    }

    for name in ("relayer", "sender", "issuer", "dest_allowed", "dest_blocked"):
        fund(keys[name].public_key)
    time.sleep(2)

    token = ensure_token(keys, state, evidence)
    bal = int(sac_balance(token, keys["sender"].public_key) or 0)
    if bal < 400_0000000 and state.get("token_owner") == "self":
        classic(keys["issuer"], [Payment(destination=keys["sender"].public_key,
                                         asset=Asset("USDC", keys["issuer"].public_key),
                                         amount="600")])
    if fresh or "account_contract" not in state or "--deploy" in sys.argv:
        account_id = deploy_account(keys, state)
    account_id = state["account_contract"]
    evidence["account_contract"] = account_id
    evidence["deploy_tx"] = state.get("deploy_tx")
    evidence["init_tx"] = state.get("init_tx")
    evidence["passkey"] = {
        "credential_id": state["passkey"]["credential_id"],
        "public_key_uncompressed": Passkey.from_pem(
            state["passkey"]["pem"], state["passkey"]["credential_id"]).public_key_uncompressed().hex(),
        "curve": "secp256r1 (P-256)",
        "verified_by": "__check_auth: WebAuthn assertion, challenge = base64url(payload hash)",
    }
    evidence["account_xlm_balance"] = xlm_balance(account_id)
    save_json(EVIDENCE_PATH, evidence)
    print(json.dumps({k: evidence[k] for k in ("account_contract", "account_xlm_balance")}, indent=2))
    run_cases(keys, state, evidence)


if __name__ == "__main__":
    main()
