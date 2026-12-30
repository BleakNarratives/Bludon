# Udon on Android (Termux, arm64)

Udon has left the kitchen. It now runs its setup screens on a Samsung tablet, no computer, no root.

Status: experimental, or al dente if you prefer. Android port by Bleak ([BleakNarratives](https://github.com/BleakNarratives)).

## Setup

You need Bun 1.5.0 or newer working in Termux.

```sh
pkg install git clang llvm patchelf
bun install
bash scripts/android-shim.sh
bun apps/cli/src/main.ts
```

## What it took

Android said no three times, in three different accents.

1. **"Unsupported target: android-arm64."** `@opentui/core` had no idea what an Android was. It is patched to use the Linux arm64 musl library, in both the asset lookup and the loader.
2. **The missing package.** `pi-tuck` and the musl library refused to install on Android. `bun.lock` now lets them in.
3. **"cannot locate symbol sinh."** Android keeps its math in `libm`, and lacks two functions musl expects. `scripts/android-shim.sh` links the math, supplies the two, and turns off heap pointer tagging so addresses fit in a JavaScript number.

## Know before you use it

- Bionic is not musl. The shim covers only the symbols found missing on one device.
- Loading the library turns off heap pointer tagging, a memory safety feature, for the whole process.
- Every reinstall that replaces the native library needs the script run again.
- Agent sessions are not tested yet. The noodles are cooked, the meal is not.
- Keep an eye on memory: a full `bun lint` killed the terminal on a tablet with 3.3 GB.

Why did the noodle refuse to leave Android? It had finally found its `libm`.
