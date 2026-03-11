use serde::Serialize;
use utoipa::ToSchema;

#[derive(Debug, Serialize, ToSchema, Clone)]
pub struct NetworkKey {
    #[schema(example = "Alpha")]
    pub name: String,
    #[schema(example = "402f862fb51a8e2d7f764877c8cc5b0c61159cee75d31237f4afbd788c09e5a2")]
    pub key: String,
}

pub const PREDEFINED_KEYS: &[(&str, &str)] = &[
    (
        "Alpha",
        "402f862fb51a8e2d7f764877c8cc5b0c61159cee75d31237f4afbd788c09e5a2",
    ),
    (
        "Beta",
        "d905a6f6efe1e258ee39fa6f9f91e5a44ab27bb2b8bd3749356be2e88e8b9988",
    ),
    (
        "Gamma",
        "f17f7fcd95b61b0072d324f15fe65eb2c4542b6d9f180ffcca8db02cc4f00dd6",
    ),
    (
        "Delta",
        "2eedd86e884066e4d38782cab1259f09d77eddceb9ce4ed113ec5e198f970e69",
    ),
    (
        "Epsilon",
        "7700bc005afd0796126f32f8cb2e14c53a50d8b2c8a1954759a2db227e963907",
    ),
    (
        "Zeta",
        "b8f214502cce7bcd8ce01d40a741dce21216bb3f31f568b53c3108942ae5b9fd",
    ),
    (
        "Eta",
        "617751832a52eb3c6115caaf756f33473794e427a21f7b643a82f39fa19e3651",
    ),
    (
        "Theta",
        "6f53f251ef60691f5b54b656bfc2a8f20924b52dbb6275ff767d262fb44b2111",
    ),
    (
        "Iota",
        "0eb8d4095e3ac0877f78066ec0d8fca329f4c5b34ba0293452b68e28d9969660",
    ),
    (
        "Kappa",
        "6d18a514e23eef046fe9ca61ea26f5f659e9e2ab0cf8b3636d0af01351d03049",
    ),
];

pub fn get_predefined_keys() -> Vec<NetworkKey> {
    PREDEFINED_KEYS
        .iter()
        .map(|(name, key)| NetworkKey {
            name: name.to_string(),
            key: key.to_string(),
        })
        .collect()
}
