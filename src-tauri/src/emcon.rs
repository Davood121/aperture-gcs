use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::State;

#[derive(Clone)]
pub struct EmconState(pub Arc<AtomicBool>);

impl EmconState {
    pub fn new() -> Self {
        Self(Arc::new(AtomicBool::new(false)))
    }

    pub fn is_active(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }

    pub fn set_active(&self, active: bool) {
        self.0.store(active, Ordering::Relaxed);
    }
}

#[tauri::command]
pub fn toggle_emcon(emcon: State<'_, EmconState>, active: bool) -> bool {
    emcon.set_active(active);
    active
}

#[tauri::command]
pub fn get_emcon_status(emcon: State<'_, EmconState>) -> bool {
    emcon.is_active()
}
