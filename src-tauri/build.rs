fn main() {
    // `generate_context!` exige que exista `frontendDist`; así `cargo test --workspace`
    // funciona también antes de la primera `pnpm build`.
    std::fs::create_dir_all("../dist").expect("no se pudo crear dist/");
    tauri_build::build();
}
