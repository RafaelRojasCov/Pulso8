//! macOS: salir desde el Dock, al cerrar la sesión o al apagar.
//!
//! AppKit termina la aplicación con `terminate:` y solo pregunta antes al delegado si este responde
//! a `applicationShouldTerminate:`. El delegado de tao no lo hace, así que esas salidas se saltaban
//! la pregunta de guardar y el último volcado del autoguardado. Aquí se le añade ese método: pide
//! cerrar la ventana principal, que sigue el mismo camino que su botón de cerrar, y cancela esta
//! salida; cuando la ventana decide cerrarse, tauri termina la aplicación por su cuenta (sin pasar
//! otra vez por `terminate:`). Si no hay ventana o no se le puede pedir, se sale en el acto: nunca
//! queda una aplicación que no se pueda cerrar.

use std::ffi::CStr;
use std::sync::OnceLock;

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool, Imp, Sel};
use objc2::{MainThreadMarker, class, msg_send, sel};
use tauri::{AppHandle, Manager};

/// `NSApplicationTerminateReply`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(usize)]
pub enum Reply {
    Cancel = 0,
    Now = 1,
}

/// Qué responder según lo que pasó al pedir cerrar la ventana (`None`: no hay ventana).
pub fn decide<E>(close: Option<Result<(), E>>) -> Reply {
    match close {
        Some(Ok(())) => Reply::Cancel,
        Some(Err(_)) | None => Reply::Now,
    }
}

static APP: OnceLock<AppHandle> = OnceLock::new();

fn should_terminate() -> Reply {
    let Some(app) = APP.get() else {
        return Reply::Now;
    };
    // `close` solo deja un mensaje en el bucle de eventos: no cierra nada aquí dentro.
    decide(app.get_webview_window("main").map(|window| window.close()))
}

/// `- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender`
unsafe extern "C-unwind" fn application_should_terminate(
    _this: *mut AnyObject,
    _cmd: Sel,
    _sender: *mut AnyObject,
) -> usize {
    should_terminate() as usize
}

/// Codificación de tipos de ese método: devuelve un `NSUInteger` y recibe self, _cmd y un objeto.
const TYPES: &CStr = c"Q@:@";

/// Añade `applicationShouldTerminate:` a `class` si aún no lo tiene. false si ya lo tenía o falla:
/// entonces se queda el que hubiera.
pub fn add_should_terminate(class: &AnyClass) -> bool {
    let selector = sel!(applicationShouldTerminate:);
    if class.instance_method(selector).is_some() {
        return false;
    }
    // SAFETY: la función tiene la firma de ese selector (`TYPES`), y `Imp` es solo su puntero sin tipo.
    let imp: Imp = unsafe {
        std::mem::transmute::<
            unsafe extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize,
            Imp,
        >(application_should_terminate)
    };
    let class = class as *const AnyClass as *mut AnyClass;
    // SAFETY: `class` es una clase registrada y válida, y la firma coincide con `TYPES`.
    let added: Bool = unsafe { objc2::ffi::class_addMethod(class, selector, imp, TYPES.as_ptr()) };
    added.as_bool()
}

/// Engancha la salida al delegado de la aplicación. Va en `setup`, en el hilo principal.
pub fn install(app: &AppHandle) {
    let _ = APP.set(app.clone());
    if MainThreadMarker::new().is_none() {
        return;
    }
    // SAFETY: hilo principal; son los métodos documentados de NSApplication.
    unsafe {
        let ns_app: Option<Retained<AnyObject>> =
            msg_send![class!(NSApplication), sharedApplication];
        let Some(ns_app) = ns_app else { return };
        let delegate: Option<Retained<AnyObject>> = msg_send![&*ns_app, delegate];
        let Some(delegate) = delegate else { return };
        if !add_should_terminate(delegate.class()) {
            return;
        }
        // AppKit puede haber anotado al asignar el delegado a qué métodos responde: se vuelve a
        // asignar para que vea el nuevo. tao guarda su propia referencia, así que nada se libera.
        let _: () = msg_send![&*ns_app, setDelegate: std::ptr::null::<AnyObject>()];
        let _: () = msg_send![&*ns_app, setDelegate: &*delegate];
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use objc2::runtime::{ClassBuilder, NSObject};
    use objc2::{ClassType, msg_send};

    #[test]
    fn with_a_window_that_accepts_the_request_this_quit_is_cancelled() {
        assert_eq!(decide::<()>(Some(Ok(()))), Reply::Cancel);
    }

    #[test]
    fn without_a_window_or_if_the_request_fails_it_quits_now() {
        assert_eq!(decide::<()>(None), Reply::Now);
        assert_eq!(decide(Some(Err("ventana cerrada"))), Reply::Now);
    }

    #[test]
    fn the_replies_are_the_appkit_values() {
        // NSTerminateCancel = 0, NSTerminateNow = 1.
        assert_eq!(Reply::Cancel as usize, 0);
        assert_eq!(Reply::Now as usize, 1);
    }

    #[test]
    fn the_added_method_answers_and_without_an_app_lets_it_quit() {
        let class = ClassBuilder::new(c"Pulso8PruebaDelegadoSalir", NSObject::class())
            .unwrap()
            .register();
        let selector = sel!(applicationShouldTerminate:);
        let object: Retained<AnyObject> = unsafe { msg_send![class, new] };
        assert!(!class.responds_to(selector));

        assert!(add_should_terminate(class));
        assert!(class.responds_to(selector));
        // En las pruebas no hay aplicación: la respuesta es salir ya, nunca quedarse sin poder salir.
        let reply: usize = unsafe {
            msg_send![&*object, applicationShouldTerminate: std::ptr::null::<AnyObject>()]
        };
        assert_eq!(reply, Reply::Now as usize);
        // No se añade dos veces.
        assert!(!add_should_terminate(class));
    }

    #[test]
    fn a_class_that_already_answers_keeps_its_own_method() {
        extern "C-unwind" fn own(_: &NSObject, _: Sel, _: *mut AnyObject) -> usize {
            42
        }
        let mut builder =
            ClassBuilder::new(c"Pulso8PruebaDelegadoPropio", NSObject::class()).unwrap();
        unsafe {
            builder.add_method(
                sel!(applicationShouldTerminate:),
                own as extern "C-unwind" fn(_, _, _) -> _,
            )
        };
        let class = builder.register();
        assert!(!add_should_terminate(class));
        let object: Retained<AnyObject> = unsafe { msg_send![class, new] };
        let reply: usize = unsafe {
            msg_send![&*object, applicationShouldTerminate: std::ptr::null::<AnyObject>()]
        };
        assert_eq!(reply, 42);
    }
}
