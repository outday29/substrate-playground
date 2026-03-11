use crate::api::AppState;
use crate::domain::network_keys::NetworkKey;
use crate::domain::node::{
    ActiveValidatorsResponse, AddReservedPeersRequest, InsertKeyRequest, ListNodesResponse,
    NodeInfo, NodeResponse, NodeSpec, RegisterValidatorRequest,
};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use std::sync::Arc;

#[utoipa::path(
    get,
    path = "/health",
    responses(
        (status = 200, description = "Server is healthy", body = String)
    )
)]
pub async fn health_check() -> &'static str {
    "ok"
}

#[utoipa::path(
    post,
    path = "/nodes",
    tag = "orchestrator",
    request_body = NodeSpec,
    responses(
        (status = 200, description = "Node creation initialized", body = NodeResponse),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn create_node(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<NodeSpec>,
) -> Result<Json<NodeResponse>, (StatusCode, String)> {
    let result = state.node_service.create_node(payload).await;
    match result {
        Ok(response) => Ok(Json(response)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes",
    tag = "orchestrator",
    responses(
        (status = 200, description = "List of nodes", body = ListNodesResponse),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn list_nodes(
    State(state): State<Arc<AppState>>,
) -> Result<Json<ListNodesResponse>, (StatusCode, String)> {
    let result = state.node_service.list_nodes().await;
    match result {
        Ok(nodes) => Ok(Json(ListNodesResponse { nodes })),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes/{name}",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to get info for")
    ),
    responses(
        (status = 200, description = "Node information", body = NodeInfo),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn get_node(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<NodeInfo>, (StatusCode, String)> {
    let result = state.node_service.get_node(&name).await;
    match result {
        Ok(info) => Ok(Json(info)),
        Err(e) if e == "Node not found" => Err((StatusCode::NOT_FOUND, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    post,
    path = "/nodes/{name}/stop",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to stop")
    ),
    responses(
        (status = 200, description = "Node stopped"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn stop_node(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    let result = state.node_service.stop_node(&name).await;
    match result {
        Ok(_) => Ok(StatusCode::OK),
        Err(e) if e == "Node not found" => Err((StatusCode::NOT_FOUND, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    post,
    path = "/nodes/{name}/start",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to start")
    ),
    responses(
        (status = 200, description = "Node started"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn start_node(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    let result = state.node_service.start_node(&name).await;
    match result {
        Ok(_) => Ok(StatusCode::OK),
        Err(e) if e == "Node not found" => Err((StatusCode::NOT_FOUND, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    post,
    path = "/nodes/{name}/restart",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to restart")
    ),
    responses(
        (status = 200, description = "Node restarted"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn restart_node(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    let result = state.node_service.restart_node(&name).await;
    match result {
        Ok(_) => Ok(StatusCode::OK),
        Err(e) if e == "Node not found" => Err((StatusCode::NOT_FOUND, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    delete,
    path = "/nodes/{name}",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to delete")
    ),
    responses(
        (status = 200, description = "Node deleted"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn delete_node(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    let result = state.node_service.delete_node(&name).await;
    match result {
        Ok(_) => Ok(StatusCode::OK),
        Err(e) if e == "Node not found" => Err((StatusCode::NOT_FOUND, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    post,
    path = "/nodes/{name}/keys",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to insert keys into")
    ),
    request_body = InsertKeyRequest,
    responses(
        (status = 200, description = "Keys inserted"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn insert_keys(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
    Json(payload): Json<InsertKeyRequest>,
) -> Result<String, (StatusCode, String)> {
    let result = state
        .node_service
        .insert_keys(&name, payload, state.db_service.clone())
        .await;
    match result {
        Ok(msg) => Ok(msg),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes/{name}/keys",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to query keys for")
    ),
    responses(
        (status = 200, description = "Keys retrieved", body = Vec<String>),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn get_inserted_keys(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<Vec<String>>, (StatusCode, String)> {
    let result = state.db_service.get_keys(&name).await;
    match result {
        Ok(keys) => Ok(Json(keys)),
        Err(e) => Err((
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Failed to read DB: {}", e),
        )),
    }
}

#[utoipa::path(
    post,
    path = "/nodes/{name}/register",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to register as validator")
    ),
    request_body = RegisterValidatorRequest,
    responses(
        (status = 200, description = "Validator registered on-chain"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn register_validator(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
    Json(payload): Json<RegisterValidatorRequest>,
) -> Result<String, (StatusCode, String)> {
    let result = state
        .node_service
        .register_validator(&name, payload, state.db_service.clone())
        .await;
    match result {
        Ok(msg) => Ok(msg),
        Err(e) if e.starts_with("Validation failed:") => Err((StatusCode::BAD_REQUEST, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/network-keys",
    tag = "orchestrator",
    responses(
        (status = 200, description = "List of predefined network keys", body = Vec<NetworkKey>)
    )
)]
pub async fn list_network_keys(State(state): State<Arc<AppState>>) -> Json<Vec<NetworkKey>> {
    Json(state.node_service.list_network_keys())
}

#[utoipa::path(
    post,
    path = "/nodes/{name}/peers",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to add peers to")
    ),
    request_body = AddReservedPeersRequest,
    responses(
        (status = 200, description = "Peers added successfully"),
        (status = 404, description = "Node not found"),
        (status = 500, description = "Internal server error")
    )
)]
pub async fn add_reserved_peers(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
    Json(payload): Json<AddReservedPeersRequest>,
) -> Result<String, (StatusCode, String)> {
    let result = state
        .node_service
        .add_reserved_peers(&name, payload.peers)
        .await;
    match result {
        Ok(msg) => Ok(msg),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes/{name}/reserved-peers",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to query reserved peers from")
    ),
    responses(
        (status = 200, description = "Reserved peers", body = Vec<String>),
        (status = 500, description = "Internal server error")
    )
)]
pub async fn get_reserved_peers(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<Vec<String>>, (StatusCode, String)> {
    let result = state.node_service.get_reserved_peers(&name).await;
    match result {
        Ok(peers) => Ok(Json(peers)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes/{name}/local-peer-id",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to query local peer ID from")
    ),
    responses(
        (status = 200, description = "Local peer ID", body = String),
        (status = 500, description = "Internal server error")
    )
)]
pub async fn get_local_peer_id(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<String>, (StatusCode, String)> {
    let result = state.node_service.get_local_peer_id(&name).await;
    match result {
        Ok(peer_id) => Ok(Json(peer_id)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes/{name}/peers",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to query connected peers from")
    ),
    responses(
        (status = 200, description = "Connected peer IDs", body = Vec<String>),
        (status = 500, description = "Internal server error")
    )
)]
pub async fn get_peers(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<Vec<String>>, (StatusCode, String)> {
    let result = state.node_service.get_peers(&name).await;
    match result {
        Ok(peers) => Ok(Json(peers)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/nodes/{name}/active-validators",
    tag = "orchestrator",
    params(
        ("name" = String, Path, description = "Node name to query active validators from")
    ),
    responses(
        (status = 200, description = "Active validators", body = ActiveValidatorsResponse)
    )
)]
pub async fn get_active_validators(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<Json<ActiveValidatorsResponse>, (StatusCode, String)> {
    let result = state.node_service.get_active_validators(&name).await;
    match result {
        Ok(validators) => Ok(Json(ActiveValidatorsResponse { validators })),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}
