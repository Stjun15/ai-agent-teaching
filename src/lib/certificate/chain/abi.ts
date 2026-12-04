/**
 * CertificateRegistry 合约 ABI（与 contracts/CertificateRegistry.sol 保持一致）
 *
 * 只保留适配层用到的方法与事件。ABI 手写在仓库里，部署脚本编译出的
 * bytecode 才是单一事实源；两者不一致时，`get` / `issue` 会立刻在链上失败，
 * 不会静默写错。
 */

export const CERTIFICATE_REGISTRY_ABI = [
  {
    type: "function",
    name: "issue",
    stateMutability: "nonpayable",
    inputs: [
      { name: "certUid", type: "string" },
      { name: "payloadHash", type: "bytes32" },
      { name: "keyVersion", type: "uint64" },
      { name: "issuedAt", type: "uint64" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "revoke",
    stateMutability: "nonpayable",
    inputs: [
      { name: "certUid", type: "string" },
      { name: "reason", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "get",
    stateMutability: "view",
    inputs: [{ name: "certUid", type: "string" }],
    outputs: [
      { name: "payloadHash", type: "bytes32" },
      { name: "keyVersion", type: "uint64" },
      { name: "issuedAt", type: "uint64" },
      { name: "revoked", type: "bool" },
    ],
  },
  {
    type: "event",
    name: "CertificateIssued",
    inputs: [
      { name: "certKey", type: "bytes32", indexed: true },
      { name: "certUid", type: "string", indexed: false },
      { name: "payloadHash", type: "bytes32", indexed: false },
      { name: "keyVersion", type: "uint64", indexed: false },
      { name: "issuedAt", type: "uint64", indexed: false },
    ],
  },
  {
    type: "event",
    name: "CertificateRevoked",
    inputs: [
      { name: "certKey", type: "bytes32", indexed: true },
      { name: "certUid", type: "string", indexed: false },
      { name: "reason", type: "string", indexed: false },
    ],
  },
] as const;
