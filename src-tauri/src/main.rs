#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod bluetooth;
mod public_ip;
mod web;
mod windows_network;

fn main() {
    app::run();
}
