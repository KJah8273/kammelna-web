# Browser interface releases with the existing Unity player

The Unity player and browser interface have separate build records. The original
`Builds/WebGL/build-manifest.json` describes the files exported by Unity Build
Automation. It must not be rewritten to claim that a browser interface update
recompiled C# or added resources to that player.

`package-web-shell.py` creates a `shell-release.json` beside that immutable
manifest. The new record explicitly says `nativeBuildReused: true` and
`unityRebuiltThisRelease: false`. It pins the original manifest and records each
browser output's exact source path, size, SHA-256 and transformation. `Menu/`
files are copied without conversion; `index.html` uses the declared Unity
template expansion with the original compiled artifact filenames.

## Package and verify

After completing and testing the source browser interface:

```bash
python3 tools/prepare-webgl.py
python3 tools/package-web-shell.py
python3 tools/validate-published-webgl.py
node tools/check-webgl.mjs
```

The compatibility command `python3 tools/update-web-shell.py` invokes this same
packager. It no longer silently overwrites exported files without provenance.

Packaging first validates the previous output, builds a separate staging copy,
validates it against the current source, then swaps it into place. Validation
failure leaves the existing release untouched. Installation failure restores it;
if restoration also fails, the error identifies a retained backup outside the
automatically cleaned staging directory. Package only after all interface files
are stable; concurrent source changes are rejected.

## What is preserved

The original manifest, loader, framework, WebAssembly, Unity data and Editor test
reports retain their original bytes. Existing gzip transport copies remain
pinned to the same uncompressed bytes. The browser overlay can replace or add
only `index.html` and `Menu/**`; removed old browser files are listed explicitly.
Unlisted files, changed native bytes, unsafe paths and symbolic links fail
validation. Unity `.meta` files and Python caches are not web outputs.

Non-browser authored inputs still have to match the compiled Unity source
manifest. A new, edited or removed native script/resource requires a new Unity
build. Existing build-setting rewrites and the previously documented exact
build-specific sprite metadata pairs remain visible in the verification report;
the shell release introduces no new metadata hash exceptions. Missing authored
metadata is rejected. Only the identified Unity Cloud Build generated namespace
and its four compiler-response files may be absent, with every such path listed
in the verification result.

The strict Unity ZIP importer is unchanged. A shell release intentionally fails
its untouched-export inventory check. Use `validate-published-webgl.py` for a
shell release; use `import-cloud-build.py` to import an actual new Unity export.
For verification of a separately downloaded public release, the published
validator's `--artifacts-only` flag checks its complete recorded inventory but
cannot compare a source checkout. Normal repository and CI checks compare both.

## Test coverage

```bash
python3 tools/test-import-cloud-build.py
python3 tools/test-web-shell-package.py
python3 tools/build-baloot-browser.py --check
node --test tools/check-table-game.cjs
```

The release workflow additionally checks the launcher, browser/native bridge,
online client and server, then runs actual browser interactions before Pages
publication. Integrity tests establish which bytes are released. Browser and
game-engine tests establish the behavior tested; a passing package hash is not a
claim of gameplay correctness or physical-device coverage.
