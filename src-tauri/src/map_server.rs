use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::{Connection, OpenFlags, params};
use tauri::http::{Request, Response, StatusCode};

static MBTILES_CONN: std::sync::OnceLock<Mutex<Option<Connection>>> = std::sync::OnceLock::new();
static CACHE_CONN: std::sync::OnceLock<Mutex<Option<Connection>>> = std::sync::OnceLock::new();

fn resolve_cache_mbtiles_path() -> PathBuf {
    let base = dirs_next_documents().unwrap_or_else(std::env::temp_dir);
    let dir = base.join("ApertureGCS").join("Maps");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("offline_cache.mbtiles")
}

fn dirs_next_documents() -> Option<PathBuf> {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return Some(PathBuf::from(profile).join("Documents"));
    }
    if let Ok(home) = std::env::var("HOME") {
        return Some(PathBuf::from(home).join("Documents"));
    }
    None
}

fn get_cache_connection() -> &'static Mutex<Option<Connection>> {
    CACHE_CONN.get_or_init(|| {
        let path = resolve_cache_mbtiles_path();
        let conn = Connection::open(path).ok().map(|c| {
            let _ = c.execute_batch(
                "CREATE TABLE IF NOT EXISTS tiles (
                    zoom_level INTEGER,
                    tile_column INTEGER,
                    tile_row INTEGER,
                    tile_data BLOB,
                    PRIMARY KEY (zoom_level, tile_column, tile_row)
                );",
            );
            c
        });
        Mutex::new(conn)
    })
}

pub fn save_cached_tile(z: u32, x: u32, y: u32, bytes: &[u8]) -> Result<(), String> {
    let tms_y = (1u32.checked_shl(z).ok_or("zoom overflow")?)
        .saturating_sub(1)
        .saturating_sub(y);
    let guard = get_cache_connection()
        .lock()
        .map_err(|_| "cache lock poisoned".to_string())?;
    let conn = guard.as_ref().ok_or("offline cache db unavailable")?;
    conn.execute(
        "INSERT OR REPLACE INTO tiles (zoom_level, tile_column, tile_row, tile_data) VALUES (?1, ?2, ?3, ?4)",
        params![z, x, tms_y, bytes],
    )
    .map_err(|e| format!("failed to save tile: {e}"))?;
    Ok(())
}

fn resolve_mbtiles_path() -> PathBuf {
    let mut candidates = vec![
        PathBuf::from("resources/maps/sample.mbtiles"),
        PathBuf::from("src-tauri/resources/maps/sample.mbtiles"),
    ];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.insert(0, dir.join("resources/maps/sample.mbtiles"));
        }
    }
    for p in candidates {
        if p.exists() {
            return p;
        }
    }
    PathBuf::from("resources/maps/sample.mbtiles")
}

fn get_connection() -> &'static Mutex<Option<Connection>> {
    MBTILES_CONN.get_or_init(|| {
        let path = resolve_mbtiles_path();
        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).ok();
        Mutex::new(conn)
    })
}

pub fn query_mbtile(z: u32, x: u32, y: u32) -> Option<Vec<u8>> {
    let tms_y = (1u32.checked_shl(z)?).saturating_sub(1).saturating_sub(y);
    if let Ok(cache_guard) = get_cache_connection().lock() {
        if let Some(cache_conn) = cache_guard.as_ref() {
            if let Ok(bytes) = cache_conn.query_row(
                "SELECT tile_data FROM tiles WHERE zoom_level = ?1 AND tile_column = ?2 AND tile_row = ?3",
                params![z, x, tms_y],
                |row| row.get::<_, Vec<u8>>(0),
            ) {
                return Some(bytes);
            }
        }
    }
    let guard = get_connection().lock().ok()?;
    let conn = guard.as_ref()?;
    conn.query_row(
        "SELECT tile_data FROM tiles WHERE zoom_level = ?1 AND tile_column = ?2 AND tile_row = ?3",
        params![z, x, tms_y],
        |row| row.get::<_, Vec<u8>>(0),
    )
    .ok()
}

pub fn parse_zxy_from_uri(uri: &str) -> Option<(u32, u32, u32)> {
    let path = uri.split('?').next().unwrap_or(uri);
    let trimmed = path.trim_end_matches(".png");
    let parts: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    let len = parts.len();
    if len < 3 {
        return None;
    }
    let z = parts[len - 3].parse::<u32>().ok()?;
    let x = parts[len - 2].parse::<u32>().ok()?;
    let y = parts[len - 1].parse::<u32>().ok()?;
    Some((z, x, y))
}

pub fn handle_map_protocol<R: tauri::Runtime>(
    _ctx: tauri::UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let uri = request.uri().to_string();
    if let Some((z, x, y)) = parse_zxy_from_uri(&uri) {
        if let Some(tile_bytes) = query_mbtile(z, x, y) {
            let content_type = if tile_bytes.starts_with(b"\xff\xd8") {
                "image/jpeg"
            } else {
                "image/png"
            };
            return Response::builder()
                .status(StatusCode::OK)
                .header("Content-Type", content_type)
                .header("Access-Control-Allow-Origin", "*")
                .body(tile_bytes)
                .unwrap_or_else(|_| Response::new(Vec::new()));
        }
    }

    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header("Access-Control-Allow-Origin", "*")
        .body(Vec::new())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}
