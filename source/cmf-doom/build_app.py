"""Build CMF Doom from source using the published CMF Arcade pack."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
BASE = 'https://dugantada.github.io/CMF-Arcade/packs/doom/'


def fetch(name, limit):
    local_pack = ROOT.parent.parent/'github-pages/packs/doom'
    if local_pack.is_dir():
        return (local_pack/name).read_bytes()
    with urlopen(BASE + name, timeout=45) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f'Oversized download: {name}')
    return data


def bank(item):
    digest = item['sha256']
    if not re.fullmatch('[a-f0-9]{64}', digest):
        raise ValueError('Invalid bank name')
    data = fetch(digest + '.bin', 131072)
    if len(data) != item['bytes'] or hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'Corrupt bank: {digest}')
    return data


def download(path):
    from v4_pack import ARCHIVE_SHA256, TABLE_TAG
    manifest = json.loads(fetch('manifest.json', 16384))
    if (manifest['format'] != 'dwp4' or manifest['tag'] != TABLE_TAG
            or len(manifest['files']) != 41):
        raise ValueError('Incompatible CMF Arcade pack')
    # The linker regenerates the final table. Only fetch the archive banks.
    with ThreadPoolExecutor(max_workers=4) as pool:
        data = b''.join(pool.map(bank, manifest['files'][:-1]))
    if hashlib.sha256(data).hexdigest() != ARCHIVE_SHA256:
        raise ValueError('Unexpected archive digest')
    path.write_bytes(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sdk', type=Path, default=ROOT/'vendor/sdk')
    parser.add_argument('--revision', type=int, choices=(4,5,6), default=6)
    target = parser.add_mutually_exclusive_group(required=True)
    target.add_argument('--output', type=Path)
    target.add_argument('--assembly', type=Path, help='Emit a relocatable image for FMC Cargo')
    parser.add_argument('--debug-elf', type=Path, help='Retain the linked ELF for local ARM testing')
    args = parser.parse_args()
    os.environ['CMF_DVFS_TRIAL'] = '1' if args.revision >= 6 else '0'
    deps = ROOT/'vendor'
    os.environ['WP2_SDK'] = str(args.sdk.resolve(strict=True))
    output = (args.output or args.assembly).resolve()
    if args.output and output.exists():
        parser.error('Choose a new output path')
    sys.path[:0] = [str(ROOT/'tools'), str(deps/'sdk/src')]
    os.environ['WP2_BUILD_DEPS'] = str(deps)
    original = Path.cwd()
    with tempfile.TemporaryDirectory(prefix='cmf-doom-') as tmp:
        try:
            build = Path(tmp)
            local = build/'local'
            local.mkdir()
            shutil.copytree(ROOT/'src', build/'src')
            shutil.copyfile(ROOT/'Cargo.toml', build/'Cargo.toml')
            setup = (ROOT/'watch/setup.rs').read_text() + '\n' + (ROOT/'watch/icon_start.rs').read_text()
            if args.revision == 4:
                setup = setup.replace('Scan for data & code', 'Scan to install')
            (build/'src/v4_setup.rs').write_text(setup)
            import assets
            assets.configure(build, local)
            download(assets.ARCHIVE)
            import lite
            lite.prepare()
            lite.compile_game()
            lite.link()
            if args.debug_elf:
                shutil.copyfile(lite.ELF, original / args.debug_elf)
            import v4_pack
            image = v4_pack.pack(lite.L, lite.ELF, assets.ARCHIVE, lite.llvm, lite.run)
            if args.assembly:
                from fmc import emit
                emit(image, output)
                return
            package = v4_pack.standalone(image, args.revision)
        finally:
            os.chdir(original)
    with output.open('xb') as target:
        target.write(package)
    print(f'{output} ({len(package)} bytes)')


if __name__ == '__main__':
    main()
