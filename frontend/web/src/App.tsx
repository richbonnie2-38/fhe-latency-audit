import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface NodeData {
  id: string;
  name: string;
  latency: number;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
  reputation: number;
  status: string;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [nodes, setNodes] = useState<NodeData[]>([]);
  const [filteredNodes, setFilteredNodes] = useState<NodeData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingNode, setCreatingNode] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending", 
    message: "" 
  });
  const [newNodeData, setNewNodeData] = useState({ name: "", latency: "", description: "" });
  const [selectedNode, setSelectedNode] = useState<NodeData | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [stats, setStats] = useState({ total: 0, verified: 0, avgLatency: 0, highRep: 0 });
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [showConnectPrompt, setShowConnectPrompt] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting } = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('FHEVM init error:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } catch (error) {
        console.error('Load error:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  useEffect(() => {
    if (nodes.length === 0) return;
    const filtered = nodes.filter(node =>
      node.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      node.description.toLowerCase().includes(searchTerm.toLowerCase())
    );
    setFilteredNodes(filtered);
    const verified = nodes.filter(n => n.isVerified).length;
    const avg = nodes.reduce((sum, n) => sum + n.publicValue1, 0) / nodes.length;
    const highRep = nodes.filter(n => n.reputation > 80).length;
    setStats({ total: nodes.length, verified, avgLatency: avg, highRep });
  }, [nodes, searchTerm]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setNodes([]);
        return;
      }
      const businessIds = await contract.getAllBusinessIds();
      const nodesList: NodeData[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          nodesList.push({
            id: businessId,
            name: businessData.name,
            latency: 0,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0,
            reputation: Math.min(100, Math.max(0, 100 - Number(businessData.publicValue1) * 2)),
            status: businessData.isVerified ? "verified" : "pending"
          });
        } catch (e) {
          console.error('Data load error:', e);
        }
      }
      setNodes(nodesList);
    } catch (e) {
      console.error('Blockchain load error:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Blockchain load failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setNodes([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create nodes" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    if (!isInitialized || fhevmInitializing) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM init" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setShowCreateModal(true);
  };

  const createNode = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not ready" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    setCreatingNode(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating node with FHE..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract signer");
      const latencyValue = parseInt(newNodeData.latency) || 0;
      const businessId = `node-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, latencyValue);
      const tx = await contract.createBusinessData(
        businessId,
        newNodeData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        Math.floor(Math.random() * 1000),
        Math.floor(Math.random() * 1000),
        newNodeData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for tx..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Node created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewNodeData({ name: "", latency: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Create failed: " + (e.message || "Error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingNode(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setShowConnectPrompt(true);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Decryption verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption error" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
  };

  const handleIsAvailable = async () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet first" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    try {
      const contract = await getContractReadOnly();
      if (!contract) throw new Error("No contract");
      const result = await contract.isAvailable();
      if (result) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Contract is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      console.error('isAvailable error:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Contract call failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const renderFHEFlow = () => {
    return (
      <div className="fhe-flow">
        <div className="flow-step">
          <div className="step-icon">🔐</div>
          <div className="step-content">
            <h4>Encrypt Latency</h4>
            <p>Node encrypts integer latency with FHE</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">📡</div>
          <div className="step-content">
            <h4>Submit to Chain</h4>
            <p>Encrypted data stored on blockchain</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">🔍</div>
          <div className="step-content">
            <h4>Offline Audit</h4>
            <p>Auditor decrypts locally with FHE SDK</p>
          </div>
        </div>
        <div className="flow-arrow">→</div>
        <div className="flow-step">
          <div className="step-icon">✅</div>
          <div className="step-content">
            <h4>Verify Proof</h4>
            <p>Submit proof for on-chain validation</p>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading DePIN Auditor...</p>
    </div>
  );

  return (
    <div className="app-container">
      <div className="neon-glow"></div>
      <header className="app-header">
        <div className="logo">
          <h1>DePIN Latency Auditor</h1>
          <p>FHE-Powered Node Verification</p>
        </div>
        <div className="header-actions">
          <button 
            onClick={handleIsAvailable} 
            className={`action-btn ${!isConnected ? 'disabled' : ''}`}
            title={!isConnected ? "Connect wallet first" : ""}
          >
            Check Contract
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
            title={!isConnected ? "Connect wallet" : !isInitialized ? "FHEVM initializing" : ""}
          >
            + New Node
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      {!isConnected && (
        <div className="connection-banner">
          <div className="banner-content">
            <span className="banner-icon">🔌</span>
            <div className="banner-text">
              <strong>Connect Wallet</strong> to initialize FHE SDK and audit nodes
            </div>
            <button 
              className="banner-close" 
              onClick={() => setShowConnectPrompt(false)}
            >
              ×
            </button>
          </div>
        </div>
      )}
      
      {showConnectPrompt && (
        <div className="modal-overlay">
          <div className="connect-prompt-modal">
            <div className="modal-header">
              <h2>Wallet Required</h2>
              <button onClick={() => setShowConnectPrompt(false)} className="close-modal">&times;</button>
            </div>
            <div className="modal-body">
              <div className="connect-icon">🔐</div>
              <h3>Connect Your Wallet</h3>
              <p>To audit node latency with FHE:</p>
              <div className="connect-steps">
                <div className="step">
                  <div className="step-number">1</div>
                  <div className="step-content">
                    <h4>Connect</h4>
                    <p>Use button in top right</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">2</div>
                  <div className="step-content">
                    <h4>Initialize FHE</h4>
                    <p>Auto-initialize after connection</p>
                  </div>
                </div>
                <div className="step">
                  <div className="step-number">3</div>
                  <div className="step-content">
                    <h4>Start Auditing</h4>
                    <p>Create nodes and verify latency</p>
                  </div>
                </div>
              </div>
              <div className="wallet-connect-center">
                <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowConnectPrompt(false)} className="cancel-btn">Cancel</button>
            </div>
          </div>
        </div>
      )}
      
      <div className="main-content-container">
        <div className="stats-section">
          <h2>Network Statistics</h2>
          <div className="stats-grid">
            <div className="stat-card">
              <h3>Total Nodes</h3>
              <div className="stat-value">{stats.total}</div>
              <div className="stat-trend">Live Network</div>
            </div>
            <div className="stat-card">
              <h3>Verified</h3>
              <div className="stat-value">{stats.verified}/{stats.total}</div>
              <div className="stat-trend">FHE Audited</div>
            </div>
            <div className="stat-card">
              <h3>Avg Latency</h3>
              <div className="stat-value">{stats.avgLatency.toFixed(1)}ms</div>
              <div className="stat-trend">Encrypted Data</div>
            </div>
            <div className="stat-card">
              <h3>High Rep</h3>
              <div className="stat-value">{stats.highRep}</div>
              <div className="stat-trend">&gt;80 Score</div>
            </div>
          </div>
        </div>
        
        <div className="fhe-section">
          <div className="section-header">
            <h2>FHE Audit Flow</h2>
            <button 
              onClick={loadData} 
              className="refresh-btn" 
              disabled={isRefreshing}
            >
              {isRefreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
          <div className="fhe-flow-container">
            {renderFHEFlow()}
          </div>
        </div>
        
        <div className="nodes-section">
          <div className="section-header">
            <h2>DePIN Nodes</h2>
            <div className="header-actions">
              <div className="search-box">
                <input 
                  type="text" 
                  placeholder="Search nodes..." 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>
              <div className="view-toggle">
                <button 
                  className={`toggle-btn ${viewMode === "list" ? "active" : ""}`}
                  onClick={() => setViewMode("list")}
                >
                  List
                </button>
                <button 
                  className={`toggle-btn ${viewMode === "grid" ? "active" : ""}`}
                  onClick={() => setViewMode("grid")}
                >
                  Grid
                </button>
              </div>
            </div>
          </div>
          
          {!isConnected && (
            <div className="view-only-notice">
              <div className="notice-icon">👁️</div>
              <div className="notice-content">
                <h4>View Only Mode</h4>
                <p>Connect wallet to enable:</p>
                <ul>
                  <li>• Create new nodes with FHE</li>
                  <li>• Decrypt and verify latency</li>
                  <li>• Full audit capabilities</li>
                </ul>
              </div>
            </div>
          )}
          
          {filteredNodes.length === 0 ? (
            <div className="no-nodes">
              <p>No nodes found</p>
              <button 
                className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
                onClick={handleCreateClick}
                title={!isConnected ? "Connect wallet" : "Create first node"}
              >
                {!isConnected ? "Connect to Create" : "Create First Node"}
              </button>
            </div>
          ) : viewMode === "list" ? (
            <div className="nodes-list">
              {filteredNodes.map((node) => (
                <div 
                  className={`node-item ${selectedNode?.id === node.id ? "selected" : ""} ${node.isVerified ? "verified" : "pending"}`} 
                  key={node.id}
                  onClick={() => setSelectedNode(node)}
                >
                  <div className="node-title">
                    {node.name}
                    <span className={`status-badge ${node.status}`}>{node.status}</span>
                  </div>
                  <div className="node-meta">
                    <span>Latency: {node.publicValue1}ms</span>
                    <span>Reputation: {node.reputation}</span>
                    <span>Created: {new Date(node.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                  <div className="node-description">{node.description}</div>
                  <div className="node-creator">Creator: {node.creator.substring(0, 6)}...{node.creator.substring(38)}</div>
                </div>
              ))}
            </div>
          ) : (
            <div className="nodes-grid">
              {filteredNodes.map((node) => (
                <div 
                  className={`node-card ${selectedNode?.id === node.id ? "selected" : ""} ${node.isVerified ? "verified" : "pending"}`} 
                  key={node.id}
                  onClick={() => setSelectedNode(node)}
                >
                  <div className="card-header">
                    <div className="card-title">{node.name}</div>
                    <div className={`card-status ${node.status}`}>{node.status}</div>
                  </div>
                  <div className="card-latency">{node.publicValue1}ms</div>
                  <div className="card-reputation">{node.reputation} score</div>
                  <div className="card-description">{node.description}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      
      {showCreateModal && (
        <ModalCreateNode 
          onSubmit={createNode} 
          onClose={() => setShowCreateModal(false)} 
          creating={creatingNode} 
          nodeData={newNodeData} 
          setNodeData={setNewNodeData}
          isEncrypting={isEncrypting}
        />
      )}
      
      {selectedNode && (
        <NodeDetailModal 
          node={selectedNode} 
          onClose={() => { 
            setSelectedNode(null); 
          }} 
          decryptData={() => handleDecryptClick(selectedNode.id)}
          isDecrypting={fheIsDecrypting} 
          isConnected={isConnected}
          isFhevmInitialized={isInitialized && !fhevmInitializing}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModalCreateNode: React.FC<{
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  nodeData: any;
  setNodeData: (data: any) => void;
  isEncrypting: boolean;
}> = ({ onSubmit, onClose, creating, nodeData, setNodeData, isEncrypting }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === 'latency') {
      const intValue = value.replace(/[^\d]/g, '');
      setNodeData({ ...nodeData, [name]: intValue });
    } else {
      setNodeData({ ...nodeData, [name]: value });
    }
  };

  return (
    <div className="modal-overlay">
      <div className="create-node-modal">
        <div className="modal-header">
          <h2>New DePIN Node</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="fhe-notice">
            <strong>FHE 🔐 Encryption</strong>
            <p>Latency data encrypted with FHE (Integer only)</p>
          </div>
          <div className="form-group">
            <label>Node Name *</label>
            <input 
              type="text" 
              name="name" 
              value={nodeData.name} 
              onChange={handleChange} 
              placeholder="Enter node name..." 
            />
          </div>
          <div className="form-group">
            <label>Latency (ms) *</label>
            <input 
              type="number" 
              name="latency" 
              value={nodeData.latency} 
              onChange={handleChange} 
              placeholder="Enter latency..." 
              step="1"
              min="0"
            />
            <div className="data-type-label">FHE Encrypted Integer</div>
          </div>
          <div className="form-group">
            <label>Description *</label>
            <textarea 
              name="description" 
              value={nodeData.description} 
              onChange={handleChange} 
              placeholder="Enter description..." 
              rows={3}
            />
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || isEncrypting || !nodeData.name || !nodeData.latency || !nodeData.description} 
            className="submit-btn"
          >
            {creating || isEncrypting ? "Encrypting..." : "Create Node"}
          </button>
        </div>
      </div>
    </div>
  );
};

const NodeDetailModal: React.FC<{
  node: NodeData;
  onClose: () => void;
  decryptData: () => Promise<number | null>;
  isDecrypting: boolean;
  isConnected: boolean;
  isFhevmInitialized: boolean;
}> = ({ node, onClose, decryptData, isDecrypting, isConnected, isFhevmInitialized }) => {
  const [decryptedValue, setDecryptedValue] = useState<number | null>(node.decryptedValue || null);

  const handleDecrypt = async () => {
    if (!isConnected) return;
    if (!isFhevmInitialized) return;
    const value = await decryptData();
    if (value !== null) {
      setDecryptedValue(value);
    }
  };

  return (
    <div className="modal-overlay">
      <div className="node-detail-modal">
        <div className="modal-header">
          <h2>Node Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        <div className="modal-body">
          <div className="node-info">
            <div className="info-item">
              <span>Name:</span>
              <strong>{node.name}</strong>
            </div>
            <div className="info-item">
              <span>Creator:</span>
              <strong>{node.creator.substring(0, 6)}...{node.creator.substring(38)}</strong>
            </div>
            <div className="info-item">
              <span>Created:</span>
              <strong>{new Date(node.timestamp * 1000).toLocaleDateString()}</strong>
            </div>
            <div className="info-item">
              <span>Reputation:</span>
              <strong>{node.reputation}/100</strong>
            </div>
            <div className="info-item">
              <span>Public Latency:</span>
              <strong>{node.publicValue1}ms</strong>
            </div>
          </div>
          <div className="data-section">
            <h3>FHE-Encrypted Data</h3>
            <div className="data-row">
              <div className="data-label">Latency Value:</div>
              <div className="data-value">
                {node.isVerified && node.decryptedValue ? 
                  `${node.decryptedValue}ms (Verified)` : 
                  decryptedValue !== null ? 
                  `${decryptedValue}ms (Decrypted)` : 
                  "🔒 FHE Encrypted"
                }
              </div>
              {!isConnected ? (
                <button 
                  className="decrypt-btn disabled"
                  title="Connect wallet to decrypt"
                >
                  🔐 Connect to Decrypt
                </button>
              ) : !isFhevmInitialized ? (
                <button 
                  className="decrypt-btn disabled"
                  title="FHEVM initializing"
                >
                  ⏳ Initializing...
                </button>
              ) : (
                <button 
                  className={`decrypt-btn ${(node.isVerified || decryptedValue !== null) ? 'decrypted' : ''}`}
                  onClick={handleDecrypt} 
                  disabled={isDecrypting}
                >
                  {isDecrypting ? (
                    "🔓 Verifying..."
                  ) : node.isVerified ? (
                    "✅ Verified"
                  ) : decryptedValue !== null ? (
                    "🔄 Re-verify"
                  ) : (
                    "🔓 Verify Decryption"
                  )}
                </button>
              )}
            </div>
            <div className="fhe-info">
              <div className="fhe-icon">🔐</div>
              <div>
                <strong>FHE Audit Process</strong>
                <p>Latency encrypted on-chain. Click verify to perform offline decryption and on-chain verification.</p>
                {!isConnected && (
                  <p className="fhe-warning">⚠️ Wallet required for decryption</p>
                )}
              </div>
            </div>
          </div>
          <div className="reputation-section">
            <h3>Node Reputation</h3>
            <div className="reputation-bar">
              <div 
                className="reputation-fill" 
                style={{ width: `${node.reputation}%` }}
              >
                <span className="reputation-value">{node.reputation}/100</span>
              </div>
            </div>
            <div className="reputation-status">
              {node.reputation > 80 ? "High Reliability" : 
               node.reputation > 60 ? "Moderate Reliability" : 
               "Low Reliability"}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button onClick={onClose} className="close-btn">Close</button>
          {!node.isVerified && isConnected && isFhevmInitialized && (
            <button 
              onClick={handleDecrypt} 
              disabled={isDecrypting}
              className="verify-btn"
            >
              {isDecrypting ? "Verifying..." : "Verify on-chain"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default App;