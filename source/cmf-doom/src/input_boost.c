#include <stdint.h>

// Renew only an already scheduled stock input timeout. The firmware owns
// both the work item and its callback, so app memory is never queued.
static void renew_wp2(void) {
#ifdef CMF_DVFS_TRIAL
    static unsigned checked;
    if (!checked) {
        const volatile uint16_t *work_init = (void *)0x1014a946;
        const volatile uint32_t *schedule = (void *)0x101be22c;
        const volatile uint32_t *callback = (void *)0x1014a770;
        checked = (work_init[0] == 0x6828 && work_init[1] == 0x490c
                   && schedule[1] == 0xea21bf13 && callback[0] == 0xf04fb538
                   && *(const volatile uint32_t *)0x1014a978 == 0x38013078) ? 1 : 2;
    }
    if (checked != 1) return;
    volatile uint8_t *input = (void *)0x38013078;
    if (*(volatile uint8_t **)0x38037d74 != input) return;
    void *work = (void *)(input + 0x168);
    unsigned old;
    __asm__ volatile("mrs %0, basepri\nmsr basepri_max, %1\nisb"
                     : "=&r"(old) : "r"(0x20) : "memory");
    // Zephyr delayed flag, idle desired state, and currently held boost.
    // Checking inside the interrupt lock prevents reviving expired work.
    if (*(volatile uint32_t *)(input + 0x16c) == 0x1014a771
        && input[0x162] == 0 && input[0x163] == 1
        && (*(volatile uint32_t *)(input + 0x174) & 8u)) {
        ((int (*)(void *, int))0x101be22f)(work, 2000);
    }
    __asm__ volatile("msr basepri, %0\nisb" :: "r"(old) : "memory");
#endif
}

#include <stdint.h>

// Renew only an already scheduled stock input timeout. The firmware owns
// both the work item and its callback, so app memory is never queued.
static void renew_wp3(void) {
#ifdef CMF_DVFS_TRIAL
    static unsigned checked;
    if (!checked) {
        const volatile uint16_t *work_init = (void *)0x1015710a;
        const volatile uint32_t *schedule = (void *)0x101dba94;
        const volatile uint32_t *callback = (void *)0x10156f34;
        checked = (work_init[0] == 0x6828 && work_init[1] == 0x490c
                   && schedule[0] == 0xbf131c4b && schedule[1] == 0x72e1ea21 && schedule[4] == 0xf02117d3 && *(const volatile uint32_t *)0x10157210 == 0xbc40f084 && callback[0] == 0xf04fb538
                   && *(const volatile uint32_t *)0x1015713c == 0x3801a5e0) ? 1 : 2;
    }
    if (checked != 1) return;
    volatile uint8_t *input = (void *)0x3801a5e0;
    if (*(volatile uint8_t **)0x3805112c != input) return;
    void *work = (void *)(input + 0x168);
    unsigned old;
    __asm__ volatile("mrs %0, basepri\nmsr basepri_max, %1\nisb"
                     : "=&r"(old) : "r"(0x20) : "memory");
    // Zephyr delayed flag, idle desired state, and currently held boost.
    // Checking inside the interrupt lock prevents reviving expired work.
    if (*(volatile uint32_t *)(input + 0x16c) == 0x10156f35
        && input[0x162] == 0 && input[0x163] == 1
        && (*(volatile uint32_t *)(input + 0x174) & 8u)) {
        ((int (*)(void *, int))0x101dba95)(work, 2000);
    }
    __asm__ volatile("msr basepri, %0\nisb" :: "r"(old) : "memory");
#endif
}


void renew_input_boost(void) {
    if (*(const volatile uint32_t *)0x1014a978 == 0x38013078) {
        renew_wp2();
    } else if (*(const volatile uint32_t *)0x1015713c == 0x3801a5e0) {
        renew_wp3();
    }
}
