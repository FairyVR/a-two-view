FROM rust:1.100-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates/ crates/
RUN cargo build --locked --release --jobs 1 -p a2view-web

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/target/release/a2view-web /usr/local/bin/
COPY ui/ /opt/a2view/ui/
ENV A2VIEW_UI_DIR=/opt/a2view/ui
USER 1000:1000
ENTRYPOINT ["a2view-web"]
