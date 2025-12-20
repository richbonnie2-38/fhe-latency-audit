pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract LatencyAuditor is ZamaEthereumConfig {
    
    // Node structure to store latency data and verification status
    struct Node {
        address owner;
        euint32 encryptedLatency;
        uint32 reportedLatency;
        uint32 verifiedLatency;
        bool isVerified;
        uint256 timestamp;
    }
    
    // Mapping to store nodes by their ID
    mapping(string => Node) public nodes;
    
    // Array to keep track of all node IDs
    string[] public nodeIds;
    
    // Events for node creation and verification
    event NodeCreated(string indexed nodeId, address indexed owner);
    event NodeVerified(string indexed nodeId, uint32 verifiedLatency);
    
    // Constructor to initialize the contract with Zama configuration
    constructor() ZamaEthereumConfig() {
    }
    
    // Function to create a new node with encrypted latency data
    function createNode(
        string calldata nodeId,
        externalEuint32 encryptedLatency,
        bytes calldata inputProof,
        uint32 reportedLatency
    ) external {
        // Check if node already exists
        require(nodes[nodeId].owner == address(0), "Node already exists");
        
        // Validate the encrypted input
        require(FHE.isInitialized(FHE.fromExternal(encryptedLatency, inputProof)), "Invalid encrypted input");
        
        // Store the node data
        nodes[nodeId] = Node({
            owner: msg.sender,
            encryptedLatency: FHE.fromExternal(encryptedLatency, inputProof),
            reportedLatency: reportedLatency,
            verifiedLatency: 0,
            isVerified: false,
            timestamp: block.timestamp
        });
        
        // Allow this contract to use the encrypted data
        FHE.allowThis(nodes[nodeId].encryptedLatency);
        
        // Make the encrypted data publicly decryptable
        FHE.makePubliclyDecryptable(nodes[nodeId].encryptedLatency);
        
        // Add the node ID to the array
        nodeIds.push(nodeId);
        
        // Emit the NodeCreated event
        emit NodeCreated(nodeId, msg.sender);
    }
    
    // Function to verify the decryption of a node's latency data
    function verifyNode(
        string calldata nodeId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        // Check if node exists
        require(nodes[nodeId].owner != address(0), "Node does not exist");
        // Check if node is already verified
        require(!nodes[nodeId].isVerified, "Node already verified");
        
        // Prepare the ciphertext for verification
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(nodes[nodeId].encryptedLatency);
        
        // Verify the decryption proof
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        // Decode the verified latency value
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        // Update the node's verified latency and status
        nodes[nodeId].verifiedLatency = decodedValue;
        nodes[nodeId].isVerified = true;
        
        // Emit the NodeVerified event
        emit NodeVerified(nodeId, decodedValue);
    }
    
    // Function to get the encrypted latency value of a node
    function getEncryptedLatency(string calldata nodeId) external view returns (euint32) {
        require(nodes[nodeId].owner != address(0), "Node does not exist");
        return nodes[nodeId].encryptedLatency;
    }
    
    // Function to get the details of a node
    function getNode(string calldata nodeId) external view returns (
        address owner,
        uint32 reportedLatency,
        uint32 verifiedLatency,
        bool isVerified,
        uint256 timestamp
    ) {
        require(nodes[nodeId].owner != address(0), "Node does not exist");
        Node storage node = nodes[nodeId];
        
        return (
            node.owner,
            node.reportedLatency,
            node.verifiedLatency,
            node.isVerified,
            node.timestamp
        );
    }
    
    // Function to get all node IDs
    function getAllNodeIds() external view returns (string[] memory) {
        return nodeIds;
    }
    
    // Function to check if the contract is available
    function isAvailable() public pure returns (bool) {
        return true;
    }
}