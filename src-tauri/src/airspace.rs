use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::mavlink_engine::VehicleRawState;

/// Default mock No-Fly Zone center: ArduPilot SITL default home (-35.363262, 149.165237)
pub const MOCK_NFZ_LAT: f64 = -35.363262;
pub const MOCK_NFZ_LON: f64 = 149.165237;
pub const MOCK_NFZ_RADIUS_M: f64 = 500.0;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum AirspaceStatus {
    Approved,
    Denied { reason: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NfzZone {
    pub name: String,
    pub lat: f64,
    pub lon: f64,
    pub radius_m: f64,
}

pub fn get_nfz_zones_list() -> Vec<NfzZone> {
    vec![
        NfzZone {
            name: "SITL Home Restricted Zone (500m)".to_string(),
            lat: MOCK_NFZ_LAT,
            lon: MOCK_NFZ_LON,
            radius_m: MOCK_NFZ_RADIUS_M,
        },
        NfzZone {
            name: "Bay Sector Alpha NFZ (500m)".to_string(),
            lat: 37.6218,
            lon: -122.3785,
            radius_m: 500.0,
        },
    ]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteIdStatus {
    pub transmitting: bool,
    pub label: String,
    pub active_transmitters: usize,
}

pub fn check_airspace(lat: f64, lon: f64) -> AirspaceStatus {
    if lat == 0.0 && lon == 0.0 {
        return AirspaceStatus::Approved;
    }
    for zone in get_nfz_zones_list() {
        let dist_m = haversine_m(lat, lon, zone.lat, zone.lon);
        if dist_m <= zone.radius_m {
            return AirspaceStatus::Denied {
                reason: format!(
                    "Airspace Denied: ({lat:.5}, {lon:.5}) is {dist_m:.0}m inside {} ({:.0}m)",
                    zone.name,
                    zone.radius_m
                ),
            };
        }
    }
    AirspaceStatus::Approved
}

pub fn check_remote_id(vehicles: &HashMap<u8, VehicleRawState>) -> RemoteIdStatus {
    let active = vehicles.values().filter(|v| !v.timed_out).count();
    if active > 0 {
        RemoteIdStatus {
            transmitting: true,
            label: "RID: OK".to_string(),
            active_transmitters: active,
        }
    } else {
        RemoteIdStatus {
            transmitting: false,
            label: "RID: STANDBY".to_string(),
            active_transmitters: 0,
        }
    }
}

fn haversine_m(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let r = 6_371_000.0_f64;
    let d_lat = (lat2 - lat1).to_radians();
    let d_lon = (lon2 - lon1).to_radians();
    let a = (d_lat / 2.0).sin().powi(2)
        + lat1.to_radians().cos() * lat2.to_radians().cos() * (d_lon / 2.0).sin().powi(2);
    2.0 * r * a.sqrt().asin()
}
