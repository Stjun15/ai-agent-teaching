// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * 证书存证注册表（演示用最小合约）
 *
 * 设计边界
 * --------
 * - 只存 **证书编号的 keccak256、payload 哈希、密钥版本、签发时间、吊销标记**；
 *   不存姓名、学号、邮箱，也不存证书正文 —— 正文留在平台，链上只存指纹。
 * - 证书不可转移：没有 transfer / approve，语义上接近 SBT（灵魂绑定凭证）。
 * - 只有 owner（部署者）能签发与吊销；生产环境应换成多签或机构联盟治理。
 * - `issue` 对同一证书编号只允许一次；重复签发直接 revert，由链下适配层
 *   先读后写做幂等。
 *
 * 事件
 * ----
 * `CertificateIssued` / `CertificateRevoked` 都带 `certKey` 索引，
 * 验证页可以按编号反查交易，区块浏览器也能直接看到存证内容。
 */
contract CertificateRegistry {
    struct Certificate {
        bytes32 payloadHash;
        uint64 keyVersion;
        uint64 issuedAt;
        bool revoked;
    }

    address public owner;

    /// key = keccak256(bytes(certUid))
    mapping(bytes32 => Certificate) private certificates;

    event CertificateIssued(
        bytes32 indexed certKey,
        string certUid,
        bytes32 payloadHash,
        uint64 keyVersion,
        uint64 issuedAt
    );
    event CertificateRevoked(
        bytes32 indexed certKey,
        string certUid,
        string reason
    );

    error NotOwner();
    error EmptyUid();
    error AlreadyIssued();
    error NotFound();
    error AlreadyRevoked();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function issue(
        string calldata certUid,
        bytes32 payloadHash,
        uint64 keyVersion,
        uint64 issuedAt
    ) external onlyOwner {
        if (bytes(certUid).length == 0) revert EmptyUid();
        bytes32 key = keccak256(bytes(certUid));
        if (certificates[key].issuedAt != 0) revert AlreadyIssued();

        certificates[key] = Certificate({
            payloadHash: payloadHash,
            keyVersion: keyVersion,
            issuedAt: issuedAt,
            revoked: false
        });

        emit CertificateIssued(key, certUid, payloadHash, keyVersion, issuedAt);
    }

    function revoke(
        string calldata certUid,
        string calldata reason
    ) external onlyOwner {
        bytes32 key = keccak256(bytes(certUid));
        Certificate storage cert = certificates[key];
        if (cert.issuedAt == 0) revert NotFound();
        if (cert.revoked) revert AlreadyRevoked();

        cert.revoked = true;
        emit CertificateRevoked(key, certUid, reason);
    }

    function get(
        string calldata certUid
    )
        external
        view
        returns (
            bytes32 payloadHash,
            uint64 keyVersion,
            uint64 issuedAt,
            bool revoked
        )
    {
        Certificate storage cert = certificates[keccak256(bytes(certUid))];
        if (cert.issuedAt == 0) revert NotFound();
        return (
            cert.payloadHash,
            cert.keyVersion,
            cert.issuedAt,
            cert.revoked
        );
    }
}
