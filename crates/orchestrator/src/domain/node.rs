use serde::{Deserialize, Serialize};

use utoipa::ToSchema;

#[derive(Debug, Serialize, Deserialize, ToSchema, Clone)]
pub struct NodeSpec {
    #[schema(example = "my-substrate-node")]
    pub name: Option<String>,
    #[schema(example = json!(["/ip4/127.0.0.1/tcp/30333/p2p/Qm..."]))]
    pub bootnodes: Option<Vec<String>>,
    #[schema(example = true)]
    pub validator: Option<bool>,
    #[schema(example = "402f862fb51a8e2d7f764877c8cc5b0c61159cee75d31237f4afbd788c09e5a2")]
    pub network_key: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NodeResponse {
    #[schema(example = "my-substrate-node")]
    pub name: String,
    #[schema(example = "Accepted")]
    pub status: String,
    #[schema(example = "Node my-substrate-node and its service have been created")]
    pub message: String,
    #[schema(example = "ws://test-node.default.svc.cluster.local:9944")]
    pub rpc_url: String,
    #[schema(
        example = "/dns4/test-node.default.svc.cluster.local/tcp/30333/p2p/12D3KooWEyoppNCUxvS7S39SBRnPF56o9qR3QutUuDf29sRNoXGg"
    )]
    pub bootnode: String,
    #[schema(example = "just node-forward my-substrate-node 9944")]
    pub forward_command: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NodeStatus {
    #[schema(example = "my-substrate-node")]
    pub name: String,
    #[schema(example = true)]
    pub active: bool,
    #[schema(example = true)]
    pub is_validator: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ListNodesResponse {
    pub nodes: Vec<NodeStatus>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct AddReservedPeersRequest {
    #[schema(example = json!(["/ip4/127.0.0.1/tcp/30333/p2p/Qm..."]))]
    pub peers: Vec<String>, // List of node names or multiaddresses
}

#[derive(Debug, Serialize, ToSchema)]
pub struct NodeInfo {
    pub name: String,
    pub active: bool,
    pub peer_id: Option<String>,
    pub bootnode: Option<String>,
    pub rpc_url: String,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct InsertKeyRequest {
    #[schema(example = "aura")]
    pub key_type: Option<String>,
    #[schema(example = "//Alice")]
    pub suri: Option<String>,
    #[schema(example = "0xd43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d")]
    pub public_key: Option<String>,
    #[schema(example = "Alice")]
    pub identity: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
pub struct RegisterValidatorRequest {
    #[schema(example = "Alice")]
    pub identity: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ActiveValidatorsResponse {
    pub validators: Vec<String>,
}
