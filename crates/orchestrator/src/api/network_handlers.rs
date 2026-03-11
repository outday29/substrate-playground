use crate::api::AppState;
use crate::domain::network::{
    BlockConnectivityRequest, LatencyRequest, ListPoliciesResponse, NetworkPolicyResponse,
    PacketLossRequest,
};
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use std::sync::Arc;

#[utoipa::path(
    post,
    path = "/network/block",
    tag = "network",
    request_body = BlockConnectivityRequest,
    responses(
        (status = 200, description = "Block policy created", body = NetworkPolicyResponse),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn block_connectivity(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<BlockConnectivityRequest>,
) -> Result<Json<NetworkPolicyResponse>, (StatusCode, String)> {
    let result = state
        .network_service
        .block_connectivity(&payload.source_node, &payload.destination_node)
        .await;

    match result {
        Ok(res) => Ok(Json(res)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    post,
    path = "/network/latency",
    tag = "network",
    request_body = LatencyRequest,
    responses(
        (status = 200, description = "Latency policy created", body = NetworkPolicyResponse),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn add_latency(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<LatencyRequest>,
) -> Result<Json<NetworkPolicyResponse>, (StatusCode, String)> {
    let result = state
        .network_service
        .add_latency(
            &payload.source_node,
            &payload.destination_node,
            payload.latency_ms,
        )
        .await;

    match result {
        Ok(res) => Ok(Json(res)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    post,
    path = "/network/packet-loss",
    tag = "network",
    request_body = PacketLossRequest,
    responses(
        (status = 200, description = "Packet loss policy created", body = NetworkPolicyResponse),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn add_packet_loss(
    State(state): State<Arc<AppState>>,
    Json(payload): Json<PacketLossRequest>,
) -> Result<Json<NetworkPolicyResponse>, (StatusCode, String)> {
    let result = state
        .network_service
        .add_packet_loss(
            &payload.source_node,
            &payload.destination_node,
            payload.loss_percent,
        )
        .await;

    match result {
        Ok(res) => Ok(Json(res)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    get,
    path = "/network/policies",
    tag = "network",
    responses(
        (status = 200, description = "List of network policies", body = ListPoliciesResponse),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn list_network_policies(
    State(state): State<Arc<AppState>>,
) -> Result<Json<ListPoliciesResponse>, (StatusCode, String)> {
    let result = state.network_service.list_network_policies().await;

    match result {
        Ok(policies) => Ok(Json(ListPoliciesResponse { policies })),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    delete,
    path = "/network/policies/{name}",
    tag = "network",
    params(
        ("name" = String, Path, description = "Policy name to delete")
    ),
    responses(
        (status = 200, description = "Policy deleted"),
        (status = 404, description = "Policy not found"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn delete_network_policy(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> Result<StatusCode, (StatusCode, String)> {
    let result = state.network_service.delete_network_policy(&name).await;

    match result {
        Ok(_) => Ok(StatusCode::OK),
        Err(e) if e == "Policy not found" => Err((StatusCode::NOT_FOUND, e)),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}

#[utoipa::path(
    delete,
    path = "/network/policies",
    tag = "network",
    responses(
        (status = 200, description = "All policies cleared"),
        (status = 500, description = "Internal server error", body = String)
    )
)]
pub async fn clear_all_policies(
    State(state): State<Arc<AppState>>,
) -> Result<StatusCode, (StatusCode, String)> {
    let result = state.network_service.clear_all_policies().await;

    match result {
        Ok(_) => Ok(StatusCode::OK),
        Err(e) => Err((StatusCode::INTERNAL_SERVER_ERROR, e)),
    }
}
