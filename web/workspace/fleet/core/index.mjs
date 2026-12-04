// The fleet protocol's pure core (design: agent-autonomous-schemas.md r2.3, sha256 db905c9d72ba5d4e…dddc7e3): no Node
// built-ins, so a page, a Worker or the app's web view loads these files as they are. Install a crypto backend
// (useCrypto: webCrypto() from ./webcrypto.mjs, or Node's) and the schemas (useSchemas) first. Everything that hashes,
// verifies or signs is async; the form checks and key lookups aren't. In Node, ../index.mjs installs both.

export { useCrypto } from "./crypto.mjs";
export { webCrypto } from "./webcrypto.mjs";
export { FREEZE, useSchemas, fleetSchema, reasonNames, bodyValidator } from "./schemas.mjs";
export { FleetError, refuse, ID, isId, newId, random, idOfBytes, bytesOfId, b64, unb64, B64LEN, sha256, sha256b64, utf8, enc, concat, bytesEqual } from "./bytes.mjs";
export { canonText, canonBytes, parseCanonical, SIGNED_MAX, SIGNED_DEPTH } from "./canonical.mjs";
export { verifyStrict, strictShape, checkPublicKey, canonicalPoint, smallOrder, keyId, keyIdInput, asKey, keyFromSeed } from "./ed25519.mjs";
export { AUDIENCES, TYPES, signedBytes, parseEnvelope, seal, sealAdd, open } from "./envelope.mjs";
export { compile } from "./schema.mjs";
export { apply as applyChainEntry, replay as replayChain, deviceKey, requireTier, serviceKeyAt, leaseKeyAt, REPO_ID_PART, repoBinding, repoKeyFp, checkRepoKey } from "./chain.mjs";
export { newRecoveryCode, showCode, readCode, recoveryKey } from "./recovery.mjs";
export { openByDevice, openByBound, openBrowserSession, SESSION_SUITES, SESSION_MODES, SESSION_SCOPES, HOST_SCOPE_KEY, STREAMS_SLOT_SUFFIX, sessionSlot, sessionScope, allowsStreams, canonicalPath, hostFingerprint, deviceFingerprint, fleetFingerprint, showFingerprint, narrowsOnly, preimageHash, verifyHostCert, verifyGrant, verifyGrantAck, verifyAgentMessage, verifyAgentReply, verifyHostOp, verifyRevocation, verifyApproval, verifyAgentTransfer, verifyTransferReceipt, checkTransferForHost, verifyLeaseRequest, verifyExecutionLease, verifyFenceAck, verifyRepoKey, verifyRepoOffer } from "./verify.mjs";
export { HPKE, deriveKeyPair, setupSender, setupRecipient, seal as hpkeSeal, open as hpkeOpen, sendExport as hpkeSendExport, receiveExport as hpkeReceiveExport } from "./hpke.mjs";
export { encKeyId, sealPackage, verifyPackage, sealCap, openCap } from "./sealed.mjs";
export { REPO_KEY_BYTES, REPO_ID, repoPassword, repoEngineId } from "./repo-ids.mjs";
export {
  HOST_CANDIDATES_TYPE, FLEET_LISTEN_PORT, CANDIDATES_MAX, SEALED_RECIPIENTS_MAX, ADDR_MAX, CANDIDATES_LIFE_MS, SEALED_PLAIN_MAX, HOST_CANDIDATES_MAX,
  parseAddr, parseIp, sealHostCandidates, openHostCandidates, usableCandidates, dialAllowed,
} from "./candidates.mjs";
export { HOST_MESSAGE_TYPE, MESSAGE_TEXT_MAX, MESSAGE_LIFE_MS, MESSAGE_RATE_PER_MIN, signHostMessage, verifyHostMessage, checkAgentMessage, checkAgentRights, pairAllowed } from "./host-message.mjs";
export {
  FLEET_HEAD_TYPE, RECEIPT_LIFE_MS, RECEIPT_SKEW_MS, RECEIPT_AGE_MS, FRESHNESS_DEADLINE_MS, FRESHNESS_CONTROL_EVENTS, verifyFleetHead, finalizeFleetHead, freshInit, freshness,
} from "./fleet-head.mjs";
export { SIG_KEYS, parseSig, requestBytes, verifyRequest } from "./request.mjs";
export {
  ROUTE as RELAY_ROUTE, COMMIT_ROUTE as RELAY_COMMIT_ROUTE, RECORD_HEADER_MAX, HEADERS_MAX, openTarget, parseOpenTarget, headerBytes, commitBody,
  parseCommit, verifyHostOpen, verifyAppOpen, verifyCommit, APP_TOKEN, APP_TOKEN_ROUTE, APP_TOKEN_MS, appTokenKey, parseAppTokenRequest,
  appTokenRequest, checkAppTokenRow, openSuite, suiteNotice, parseSuiteNotice,
} from "./relay.mjs";
export {
  ADMIT_ROUTE, EPOCHS_ROUTE, AUTH_HEADER, ANSWER_HEADER, REQUEST_MAX, ANSWER_MAX, CONTROL_SKEW_MS, CALL_ID_TTL_MS, FEED_MAX, ADMIT_REFUSALS,
  CURSOR_EXPIRED, SCHEMAS as CONTROL_SCHEMAS,
  controlKey, signControlRequest, parseControlAuth, verifyControlRequest, signControlAnswer, verifyControlAnswer, parseAdmitRequest, parseEpochsTarget,
  epochsTarget,
} from "./control.mjs";
export { APP_TOKEN_RATE, handleAppToken, handleControl } from "./worker.mjs";
export { LEASE_ROUTE, LEASE_BODY_MAX, LEASE_TTL_MS, LEASE_SKEW_MS, LEASE_GATE_MARGIN_MS, LEASE_RATE_HOST, LEASE_RATE_AGENT, LEASE_RATE_SOURCE, leaseHostLimit, NONCE_KEEP_MS, firstLeaseGateOpen, handleLease, nextExpiry } from "./lease-service.mjs";
export {
  CHAIN_ROUTE, CHAIN_PAGE_ENTRIES, CHAIN_PAGE_BYTES, CHAIN_ENTRY_MAX, CHAIN_READ_MS, CHAIN_NONCE_KEEP_MS, CHAIN_RATE_HOST, CHAIN_RATE_SOURCE, chainTarget, parseChainTarget,
  parseChainPage, handleChainRead, chainPageBody,
} from "./chain-service.mjs";
export {
  GRANT_ROUTE, GRANT_PAIRS_MAX, GRANT_RESULT_MAX, GRANT_READ_BYTES, GRANT_READ_MS, GRANT_RATE_HOST, GRANT_RATE_SOURCE, grantTarget, parseGrantTarget,
  parseGrantRead, handleGrantRead, grantReadBody,
} from "./grant-service.mjs";
export {
  CANDIDATES_ROUTE, CANDIDATES_MS, CANDIDATES_RATE_PUT, CANDIDATES_RATE_GET, candidatesTarget, parseCandidatesTarget, handleCandidatesPut, handleCandidatesGet,
} from "./candidates-service.mjs";
