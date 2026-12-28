#![no_std]
#![no_main]
use cmf_wp2_app::{
    memory::Memory, Api, BUTTON, CROWN, FILE_CHUNK, PAUSE, RESUME, TOUCH_DOWN, TOUCH_UP,
};
use core::{ptr::addr_of_mut, slice};
cmf_wp2_app::entry!(run);
type Io = extern "C" fn(i32, i32, usize, *mut u8, usize) -> i32;
extern "C" {
    fn boot(
        mem: *mut u8,
        len: usize,
        io: Io,
        exit: extern "C" fn(i32),
        log: extern "C" fn(*const u8),
    ) -> i32;
    fn pixels() -> *const u8;
    fn palette() -> *const u8;
    fn key(k: i32, down: i32);
    #[cfg(cmf_dvfs)]
    fn renew_input_boost();
    fn tick();
    fn query(i: i32) -> i32;
    fn mix16(out: *mut i16, n: i32);
}
fn api() -> &'static Api {
    cmf_wp2_app::api().unwrap()
}
extern "C" fn exit(code: i32) {
    (api().exit)(code)
}
extern "C" fn log(_: *const u8) {}
// Synchronous UI reads into the owned arena. The record lives inside the app image.
static mut READ: [u32; 4] = [0; 4];
#[inline(always)]
fn count(_: usize, _: u32) {}
const FILES: [&str; 8] = [
    "doom.dwp", "config", "save0", "save1", "save2", "save3", "save4", "save5",
];
// The C engine uses sequential writes. Separate save and cfg files never alias the archive.
extern "C" fn io(id: i32, op: i32, off: usize, p: *mut u8, n: usize) -> i32 {
    let Some(&name) = FILES.get(id as usize) else {
        return -22;
    };
    let a = api();
    if op == 1 && id != 0 {
        let mut buf = [0u8; 2048];
        let mut size = 0;
        while size <= 262144 {
            let k = a.file_read(name, size, &mut buf);
            if k < 0 {
                return k;
            }
            size += k as usize;
            if id >= 2 {
                refill();
            }
            if k < buf.len() as i32 {
                return size as i32;
            }
        }
        return -22;
    }
    if p.is_null() || n > 262144 {
        return -22;
    }
    if op == 0 && id == 0 && n > 0 && n <= 16384 {
        let start = a.now();
        let rec = addr_of_mut!(READ);
        unsafe {
            rec.write([0x0c1e, off as u32, p as u32, n as u32]);
        }
        let result = (a.lv_submit)(rec.cast(), 16);
        count(0, 1);
        count(1, a.now().wrapping_sub(start));
        return result;
    }
    if op == 0 {
        let mut done = 0usize;
        for chunk in unsafe { slice::from_raw_parts_mut(p, n) }.chunks_mut(2048) {
            let k = a.file_read(name, off + done, chunk);
            if k < 0 {
                return k;
            }
            if id >= 2 {
                refill();
            }
            done += k as usize;
            if (k as usize) < chunk.len() {
                break;
            }
        }
        return done as i32;
    }
    if op != 2 || id == 0 {
        return -22;
    }
    let mut append = off > 0;
    for chunk in unsafe { slice::from_raw_parts(p, n) }.chunks(FILE_CHUNK) {
        if a.file_write(name, chunk, append) != chunk.len() as i32 {
            return -5;
        }
        if id >= 2 {
            refill();
        }
        append = true;
    }
    n as i32
}
fn draw(frame: &mut [u16]) {
    extern "C" {
        fn panel(frame: *mut u16, idx: *const u8, pal: *const u8);
    }
    assert_eq!(frame.len(), 466 * 466);
    unsafe { panel(frame.as_mut_ptr(), pixels(), palette()) }
}
const TOUCH_MOVE: u8 = 12;
static CONTROL_FONT: [[u8; 8]; 26] = [[0x0C, 0x1E, 0x33, 0x33, 0x3F, 0x33, 0x33, 0x00],[0x3F, 0x66, 0x66, 0x3E, 0x66, 0x66, 0x3F, 0x00],[0x3C, 0x66, 0x03, 0x03, 0x03, 0x66, 0x3C, 0x00],[0x1F, 0x36, 0x66, 0x66, 0x66, 0x36, 0x1F, 0x00],[0x7F, 0x46, 0x16, 0x1E, 0x16, 0x46, 0x7F, 0x00],[0x7F, 0x46, 0x16, 0x1E, 0x16, 0x06, 0x0F, 0x00],[0x3C, 0x66, 0x03, 0x03, 0x73, 0x66, 0x7C, 0x00],[0x33, 0x33, 0x33, 0x3F, 0x33, 0x33, 0x33, 0x00],[0x1E, 0x0C, 0x0C, 0x0C, 0x0C, 0x0C, 0x1E, 0x00],[0x78, 0x30, 0x30, 0x30, 0x33, 0x33, 0x1E, 0x00],[0x67, 0x66, 0x36, 0x1E, 0x36, 0x66, 0x67, 0x00],[0x0F, 0x06, 0x06, 0x06, 0x46, 0x66, 0x7F, 0x00],[0x63, 0x77, 0x7F, 0x7F, 0x6B, 0x63, 0x63, 0x00],[0x63, 0x67, 0x6F, 0x7B, 0x73, 0x63, 0x63, 0x00],[0x1C, 0x36, 0x63, 0x63, 0x63, 0x36, 0x1C, 0x00],[0x3F, 0x66, 0x66, 0x3E, 0x06, 0x06, 0x0F, 0x00],[0x1E, 0x33, 0x33, 0x33, 0x3B, 0x1E, 0x38, 0x00],[0x3F, 0x66, 0x66, 0x3E, 0x36, 0x66, 0x67, 0x00],[0x1E, 0x33, 0x07, 0x0E, 0x38, 0x33, 0x1E, 0x00],[0x3F, 0x2D, 0x0C, 0x0C, 0x0C, 0x0C, 0x1E, 0x00],[0x33, 0x33, 0x33, 0x33, 0x33, 0x33, 0x3F, 0x00],[0x33, 0x33, 0x33, 0x33, 0x33, 0x1E, 0x0C, 0x00],[0x63, 0x63, 0x63, 0x6B, 0x7F, 0x77, 0x63, 0x00],[0x63, 0x63, 0x36, 0x1C, 0x1C, 0x36, 0x63, 0x00],[0x33, 0x33, 0x33, 0x1E, 0x0C, 0x0C, 0x1E, 0x00],[0x7F, 0x63, 0x31, 0x18, 0x4C, 0x66, 0x7F, 0x00]];
fn touch_button(x: i16, y: i16, menu: bool) -> i32 {
    match (x, y) {
        (_, 0..=97) if menu => 27,
        (_, 0..=97) => if x < 233 {32} else {unsafe {query(13)}},
        (_, 368..=465) if menu => 13,
        (_, 368..=465) => if x < 233 {172} else {174},
        (0..=89, _) => if y < 233 {173} else {175},
        (376..=465, _) if menu => if y < 233 {172} else {174},
        (376..=465, _) => if y < 233 {44} else {46},
        _ => if menu {13} else {157},
    }
}

fn controls_text(frame: &mut [u16], center: usize, y: usize, line: &[u8], color: u16) {
    let x = center - line.len() * 8;
    for (column, &letter) in line.iter().enumerate() {
        if letter == b' ' {continue;}
        for (row, &bits) in CONTROL_FONT[(letter-b'A') as usize].iter().enumerate() {
            for bit in 0..8 {
                if bits & (1<<bit) != 0 {
                    let at = (y+row*2)*466+x+column*16+bit*2;
                    frame[at..at+2].fill(color);
                    frame[at+466..at+468].fill(color);
                }
            }
        }
    }
}

fn draw_controls(frame: &mut [u16]) {
    frame.fill(0x0841);
    controls_text(frame, 233, 77, b"TOUCH CONTROLS", 0xfd20);
    for (i, line) in [
        &b"LEFT EDGE MOVE"[..], b"RIGHT EDGE STRAFE", b"BOTTOM EDGE TURN",
        b"CENTER FIRE", b"TOP USE OR WEAPON", b"SWIPE UP FOR MAP", b"TAP CENTER TO RETURN",
    ].iter().enumerate() {
        controls_text(frame, 233, 112+i*30, line, 0xffff);
    }
    controls_text(frame, 233, 344, b"DOOM MENU", 0xfd20);
}

// Eight-pixel masks scaled to 40 px. Keep the artwork in the black margins.
const UP: [u8; 8] = [0x18,0x3c,0x7e,0xff,0x18,0x18,0x18,0x18];
const LEFT: [u8; 8] = [0x10,0x30,0x70,0xff,0xff,0x70,0x30,0x10];
const TURN: [u8; 8] = [0x20,0x60,0xff,0x63,0x23,0x03,0x03,0x03];
const HAND: [u8; 8] = [0x10,0x54,0x55,0x55,0x7f,0xbf,0x7e,0x3c];
const WEAPON: [u8; 8] = [0x00,0x40,0xff,0xff,0x74,0x78,0x60,0xc0];
const CHECK: [u8; 8] = [0,1,3,6,0x8c,0xd8,0x70,0x20];

fn draw_touch_buttons(mut frame: Option<&mut [u16]>, menu: bool) {
    let buttons = [
        (32, 178, UP), (32, 288, UP),
        (434, 178, LEFT), (434, 288, LEFT),
        (151, 406, TURN), (315, 406, TURN),
        (151, 60, HAND), (315, 60, WEAPON),
        (233, 53, TURN), (233, 411, CHECK),
    ];
    for (index, &(cx, cy, rows)) in buttons.iter().enumerate() {
        if index >= 4 && (index >= 8) != menu {continue;}
        for (row, &mask) in rows.iter().enumerate() {
            let y = cy - 20 + 5 * if index == 1 {7-row} else {row};
            let bits = if index == 3 || index == 5 {mask.reverse_bits()} else {mask};
            for col in 0..8 {
                if bits & (0x80 >> col) == 0 {continue;}
                let x = cx - 20 + col * 5;
                if let Some(buf) = frame.as_deref_mut() {
                    for dy in 0..5 {
                        let start = (y + dy) * 466 + x;
                        buf[start..start+5].fill(0xfd20);
                    }
                } else {
                    api().rect(x as i16, y as i16, 5, 5, 0xfd20);
                }
            }
        }
    }
}

fn press(k: i32, down: bool) {
    if k != 0 {
        unsafe { key(k, down as i32) }
    }
}
fn button(x: i16, y: i16, menu: bool) -> i32 {
    if menu && y < 80 {
        return 27;
    }
    if unsafe { query(10) != 0 } {
        return if x < 200 { 110 } else { 121 };
    }
    if unsafe { query(11) != 0 } {
        return if x < 140 {
            127
        } else if unsafe { query(12) == 0 } {
            97
        } else {
            13
        };
    }
    if menu {
        return if y < 170 {
            173
        } else if y > 300 {
            175
        } else if x < 110 {
            27
        } else {
            13
        };
    }
    if unsafe { query(6) == 0 } {
        return 27;
    }
    crown_contact(x,y)
}

// panel.c places the 360 x 270 game image inside a black movement rim.
fn crown_swipe(x:i16,y:i16,u:i16,v:i16) -> i32 {
    let left = x-u;
    let down = v-y;
    if x>233 && y<233 && u<233 && v>233 && left>=90 && down>=90
        && left*2>=down && down*2>=left {
        9 // automap
    } else if down.abs()>=100 && down.abs()>left.abs() {
        if down>0 {32} else {27} // use, menu
    } else if left>=100 && left>down.abs() {
        unsafe {query(13)} // next weapon
    } else {0}
}

fn crown_contact(x:i16,y:i16) -> i32 {
    if (53..413).contains(&x) && (98..368).contains(&y) {
        return 157;
    }
    let dx = i32::from(x) - 233;
    let dy = i32::from(y) - 233;
    let (ax, ay) = (dx.abs(), dy.abs());
    if ax > ay {
        if dx < 0 {
            44
        } else {
            46
        }
    } else if dy < 0 {
        173
    } else {
        175
    }
}
static mut PCM: [i16; 512] = [0; 512];
// All calls run on the single game thread. During level changes the C
// reader also invokes this after a completed I/O, once S_Start has returned.
// No Rust slice lives across a mixer call. The guard protects first-use I/O.
static mut AUDIO: bool = false;
static mut SENT: usize = 1024;
static mut MIXING: bool = false;
#[no_mangle]
pub extern "C" fn refill() {
    let a = api();
    unsafe {
        if !AUDIO || MIXING {
            return;
        }
        MIXING = true;
        let mark = a.now();
        let p = addr_of_mut!(PCM).cast::<i16>();
        if SENT == 1024 && a.audio_queued() < 3072 {
            let before = a.now();
            mix16(p, 512);
            count(2, 1);
            count(3, a.now().wrapping_sub(before));
            SENT = 0;
        }
        if SENT < 1024 {
            let bytes = slice::from_raw_parts(p.cast::<u8>(), 1024);
            let n = a.audio_write(&bytes[SENT..]);
            if n < 0 {
                AUDIO = false;
                a.audio_close();
            } else {
                SENT += n as usize;
            }
        }
        count(8, a.now().wrapping_sub(mark));
        MIXING = false;
    }
}
fn choose_controls(a: &Api) -> Option<bool> {
    loop {
        a.rect(0, 0, 466, 466, 0x0841);
        centered(a, 80, "CMF Doom", 0xfd20);
        a.rect(73, 147, 320, 70, 0x2104);
        a.rect(73, 246, 320, 70, 0x2104);
        centered(a, 175, "Crown Controls", 0xffff);
        centered(a, 274, "Touch Only", 0xffff);
        a.show();
        loop {
            let Some(event) = a.event(100) else {continue};
            match event.kind {
                BUTTON => return None,
                RESUME => break,
                TOUCH_UP if (73..393).contains(&event.x) => {
                    if (147..217).contains(&event.y) {return Some(false);}
                    if (246..316).contains(&event.y) {
                        a.rect(0, 0, 466, 466, 0);
                        draw_touch_buttons(None, false);
                        centered(a, 224, "Loading DOOM", 0xffff);
                        a.show();
                        return Some(true);
                    }
                }
                _ => {}
            }
        }
    }
}

fn run(a: &'static Api) -> i32 {
    if a.width != 466 || a.height != 466 {
        return -19;
    }
    let Some(touch_only) = choose_controls(a) else {return 0};
    let Ok(mem) = Memory::open(a) else { return -19 };
    let Ok(mut display) = a.display() else {
        return -19;
    };
    let Ok(mut arena) = mem.take(3014656..=3670016) else {
        return -12;
    };
    let ram = arena.as_mut_slice();
    // The SDK maps both the crown and a right swipe to BUTTON. Claiming
    // back prevents the loader from force-closing the app after a swipe.
    a.own_back(true);
    let boot_start = a.now();
    let rc = unsafe { boot(ram.as_mut_ptr(), ram.len(), io, exit, log) };
    count(9, a.now().wrapping_sub(boot_start));
    if rc != 0 {
        return rc;
    }
    a.keep_screen_on(true);
    unsafe {
        AUDIO = a.audio_open(16) == 0;
    }
    let (mut held, mut turn, mut remaining) = (0, 0, 0);
    // Key-up cannot cancel a touch before DOOM has sampled it.
    let (mut key_pending, mut release_pending) = (false, false);
    let mut paused = false;
    let mut help = false;
    let mut help_dirty = false;
    let mut crown_touch = None;
    let mut pending_contact = 0;
    let mut contact_at = 0u32;
    if !touch_only {
        // SDK MOVES record. Older loaders still report release coordinates.
        static MOVES: [u8;5] = [0x20,1,0,0,1];
        (a.lv_submit)(MOVES.as_ptr(), MOVES.len());
    }
    let mut edge_touch = None;
    let mut edge_key = 0;
    let mut due = a.now();
    #[cfg(cmf_dvfs)]
    let mut boost_at = due;
    let mut frac = 0;
    loop {
        let wait = if paused || help {
            100
        } else if (due.wrapping_sub(a.now()) as i32) > 5 {
            1
        } else {
            0
        };
        if let Some(e) = a.event(wait) {
            if help && !paused {
                if e.kind == TOUCH_UP || e.kind == BUTTON {
                    help = false;
                    due = a.now();
                    if e.kind == TOUCH_UP && e.y >= 325 {
                        held = 27;
                        press(held, true);
                        release_pending = true;
                    }
                }
                continue;
            }
            match e.kind {
                BUTTON if e.x == 1 => {
                    crown_touch = None;
                    pending_contact = 0;
                    edge_touch = None;
                    edge_key = 0;
                    count(10, 1);
                    // A right drag may consume the release on some screens.
                    press(held, false);
                    held = 0;
                    key_pending = false;
                    release_pending = false;
                }
                BUTTON => break,
                PAUSE => {
                    crown_touch = None;
                    pending_contact = 0;
                    edge_touch = None;
                    edge_key = 0;
                    help_dirty = help;
                    press(held, false);
                    press(turn, false);
                    held = 0;
                    key_pending = false;
                    release_pending = false;
                    turn = 0;
                    remaining = 0;
                    paused = true;
                    unsafe {
                        SENT = 1024;
                    }
                }
                RESUME => {
                    help_dirty = help;
                    paused = false;
                    due = a.now();
                    #[cfg(cmf_dvfs)]
                    { boost_at = due; }
                }
                TOUCH_DOWN if !paused && (held == 0 || release_pending) => {
                    press(held, false);
                    let menu = unsafe { query(3) != 0 };
                    let live = touch_only && !menu && unsafe { query(6) == 1 };
                    held = if touch_only && (live || menu) {
                        touch_button(e.x, e.y, menu)
                    } else {
                        button(e.x, e.y, menu)
                    };
                    crown_touch = None;
                    pending_contact = 0;
                    edge_touch = None;
                    if !touch_only && !menu && unsafe {query(6)==1} {
                        crown_touch = Some((e.x,e.y));
                        pending_contact = held;
                        contact_at = a.now();
                        held = 0;
                    }
                    if live && (e.y < 98 || e.y >= 368) {
                        edge_touch = Some((e.x, e.y));
                        // Keep a neutral swipe origin between TURN L and TURN R.
                        if e.y < 98 || (201..265).contains(&e.x) {
                            edge_key = held;
                            held = 0;
                        } else {
                            edge_key = 0;
                        }
                    }
                    if held == 97 && unsafe { query(11) != 0 } {
                        press(97, true);
                        press(97, false);
                        held = 13;
                    }
                    press(held, true);
                    key_pending = true;
                    release_pending = false;
                }
                TOUCH_MOVE if crown_touch.is_some() => {
                    if let Some((x,y)) = crown_touch {
                        if x.abs_diff(e.x)>32 || y.abs_diff(e.y)>32 {
                            pending_contact = 0;
                            press(held,false);
                            held = 0;
                            key_pending = false;
                        }
                    }
                }
                TOUCH_MOVE if edge_touch.is_some() => {
                    if let Some((_, y)) = edge_touch {
                        if y.abs_diff(e.y) > 30 {
                            edge_key = 0;
                            press(held, false);
                            held = 0;
                            key_pending = false;
                        }
                    }
                }
                TOUCH_UP => {
                    if let Some((x,y)) = crown_touch.take() {
                        let action = crown_swipe(x,y,e.x,e.y);
                        if action!=0 || pending_contact!=0 {
                            press(held,false);
                            held = if action!=0 {action} else {pending_contact};
                            press(held,true);
                            key_pending = true;
                        }
                        pending_contact = 0;
                    }
                    if let Some((x, y)) = edge_touch.take() {
                        let vertical = y.abs_diff(e.y) > x.abs_diff(e.x);
                        if vertical && y < 98 && e.y >= 320 {
                            press(held, false);
                            held = 0;
                            help = true;
                            help_dirty = true;
                        } else if vertical && y >= 368 && e.y <= 145 {
                            press(held, false);
                            held = 9;
                            press(held, true);
                            key_pending = true;
                        } else if held == 0 && x.abs_diff(e.x) <= 45 && y.abs_diff(e.y) <= 45 {
                            held = edge_key;
                            press(held, true);
                            key_pending = true;
                        }
                        edge_key = 0;
                    }
                    if key_pending {
                        release_pending = true;
                    } else {
                        press(held, false);
                        held = 0;
                    }
                }
                CROWN if !paused && !touch_only => {
                    press(turn, false);
                    turn = if unsafe { query(3) != 0 } {
                        if e.delta > 0 {
                            175
                        } else {
                            173
                        }
                    } else if e.delta > 0 {
                        174
                    } else {
                        172
                    };
                    press(turn, true);
                    remaining = 3;
                }
                _ => {}
            }
        }
        if paused {
            continue;
        }
        refill();
        if help {
            if help_dirty {
                if let Ok(Some(mut frame)) = display.try_acquire() {
                    draw_controls(frame.pixels());
                    help_dirty = frame.present().is_err();
                }
            }
            continue;
        }
        let now = a.now();
        // Only live levels. The loader pause path already skips this loop.
        #[cfg(cmf_dvfs)]
        if now.wrapping_sub(boost_at) >= 450 {
            boost_at = now;
            if unsafe { query(6) == 1 && query(3) == 0 } {
                unsafe { renew_input_boost() };
            }
        }
        if (now.wrapping_sub(due) as i32) < 0 {
            continue;
        }
        if now.wrapping_sub(due) > 150 {
            due = now
        }
        frac += 1000;
        due = due.wrapping_add(frac / 35);
        frac %= 35;
        // Quick taps fire on release. Stationary holds repeat after four tics.
        if pending_contact!=0 && now.wrapping_sub(contact_at)>=115 {
            held = pending_contact;
            pending_contact = 0;
            press(held,true);
        }
        let mark = a.now();
        unsafe { tick() }
        count(4, 1);
        count(5, a.now().wrapping_sub(mark));
        key_pending = false;
        if release_pending {
            press(held, false);
            held = 0;
            release_pending = false;
        }
        if remaining > 0 {
            remaining -= 1;
            if remaining == 0 {
                press(turn, false);
                turn = 0;
            }
        }
        if let Ok(Some(mut f)) = display.try_acquire() {
            let mark = a.now();
            draw(f.pixels());
            if touch_only {
                draw_touch_buttons(Some(f.pixels()), unsafe {query(3) != 0});
            }
            count(6, 1);
            count(7, a.now().wrapping_sub(mark));
            let _ = f.present();
        }
    }
    if unsafe { AUDIO } {
        a.audio_close();
    }
    a.keep_screen_on(false);
    0
}
