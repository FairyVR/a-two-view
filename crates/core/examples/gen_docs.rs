//! Prints the registry as Markdown for the vault:
//! `cargo run -q -p a2view-core --example gen_docs > A2-View-Vault/API/Endpoints.md`

use a2view_core::{Status, registry};

fn main() {
    println!("> [!warning] Generated from `crates/core/endpoints.json`. Do not edit by hand.\n");
    println!(
        "{} endpoints. Background and gotchas: [[API Discovery]].",
        registry().len()
    );

    // Stable sort: one table per category, registry order kept inside each.
    let mut by_category: Vec<_> = registry().iter().collect();
    by_category.sort_by_key(|e| &e.category);

    let mut category = "";
    for e in by_category {
        if e.category != category {
            category = &e.category;
            println!("\n## {category}\n");
            println!("| id | method | path | scope | status |");
            println!("| --- | --- | --- | --- | --- |");
        }
        let status = match e.status {
            Status::Verified => "verified",
            Status::Unverified => "**unverified**",
            Status::Deprecated => "deprecated",
        };
        println!(
            "| `{}` | {} | `{}` | `{}` | {} |",
            e.id, e.method, e.path, e.permission, status
        );
    }

    println!("\n## Notes\n");
    for e in registry() {
        if let Some(notes) = &e.notes {
            println!("- **`{}`**: {}", e.id, notes);
        }
    }
}
