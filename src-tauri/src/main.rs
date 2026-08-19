#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod bluetooth;
mod network;
mod public_ip;
mod web;

#[cfg(not(windows))]
mod macos_network;

#[cfg(windows)]
mod windows_network;

fn main() {
    app::run();
}
