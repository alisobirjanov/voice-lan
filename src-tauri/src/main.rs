// Без лишнего окна консоли в релизной сборке на Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    lan_voice_lib::run()
}
