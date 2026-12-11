//! Menú de macOS. El «Salir» predefinido termina la aplicación sin pasar por el cierre de la
//! ventana, y con él Cmd+Q se saltaría la pregunta de guardar. Aquí «Salir» pide cerrar la ventana,
//! que sigue el mismo camino que su botón de cerrar.

use tauri::menu::{
    Menu, MenuBuilder, MenuEvent, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder,
};
use tauri::{AppHandle, Manager, Wry};

const QUIT_ID: &str = "salir";

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let quit = MenuItemBuilder::with_id(QUIT_ID, "Salir de Pulso8")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "Pulso8")
        .item(&PredefinedMenuItem::about(
            app,
            Some("Acerca de Pulso8"),
            None,
        )?)
        .separator()
        .item(&PredefinedMenuItem::services(app, Some("Servicios"))?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, Some("Ocultar Pulso8"))?)
        .item(&PredefinedMenuItem::hide_others(
            app,
            Some("Ocultar otras"),
        )?)
        .item(&PredefinedMenuItem::show_all(app, Some("Mostrar todo"))?)
        .separator()
        .item(&quit)
        .build()?;
    // Sin Deshacer ni Rehacer: sus atajos (Cmd+Z) son de la canción y deben llegar a la página.
    let edit = SubmenuBuilder::new(app, "Edición")
        .item(&PredefinedMenuItem::cut(app, Some("Cortar"))?)
        .item(&PredefinedMenuItem::copy(app, Some("Copiar"))?)
        .item(&PredefinedMenuItem::paste(app, Some("Pegar"))?)
        .item(&PredefinedMenuItem::select_all(
            app,
            Some("Seleccionar todo"),
        )?)
        .build()?;
    let window = SubmenuBuilder::new(app, "Ventana")
        .item(&PredefinedMenuItem::minimize(app, Some("Minimizar"))?)
        .item(&PredefinedMenuItem::maximize(app, Some("Ampliar"))?)
        .separator()
        .item(&PredefinedMenuItem::close_window(
            app,
            Some("Cerrar ventana"),
        )?)
        .build()?;
    MenuBuilder::new(app)
        .items(&[&app_menu, &edit, &window])
        .build()
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    if event.id() != QUIT_ID {
        return;
    }
    match app.get_webview_window("main") {
        // `close`, no `destroy`: así la página puede preguntar por los cambios sin guardar.
        Some(window) => {
            let _ = window.close();
        }
        None => app.exit(0),
    }
}
