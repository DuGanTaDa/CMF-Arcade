"""Emit the compressed, freshly linked ARM image for the FMC linker and packer."""
import struct


def emit(image, path):
    data, entry, relocations, _ = image
    # The outer SDK supplies WP2_ABI_MINOR for the store packager.
    lines = ['.syntax unified', '.thumb', '.section .entry,"ax",%progbits',
             '.balign 4', 'doom_base:']
    cursor = 0
    for offset in sorted([*relocations, entry, len(data)]):
        if not cursor <= offset <= len(data):
            raise ValueError('Overlapping relocation or entry')
        for i in range(cursor, offset, 32):
            lines.append('.byte ' + ','.join(map(str, data[i:min(i+32, offset)])))
        cursor = offset
        if offset == entry:
            lines.extend(['.global _start', '.thumb_func', '_start:'])
        elif offset < len(data):
            value, = struct.unpack_from('<I', data, offset)
            lines.append(f'.word doom_base + {value}')
            cursor += 4
    lines.append('.balign 4')
    path.write_text('\n'.join(lines) + '\n', encoding='ascii')
