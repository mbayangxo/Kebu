"""Install the pinned Linux x86-64 dependencies for the disposable Kebu harness."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
RUNTIME = Path(os.environ.get("KEBU_LOCAL_RUNTIME_DIR", ROOT.parent / ".kebu-local-runtime")).resolve()
DOWNLOADS = RUNTIME / "downloads"
RELEASES = {
    "auth.tar.xz": (
        "https://github.com/supabase/auth/releases/download/v2.200.0/auth-v2.200.0-amd64.tar.xz",
        "99584134a45538a950f880ed53edc2a08164e08b1d5fd8c61afde968c856bb3f",
    ),
    "postgrest.tar.xz": (
        "https://github.com/PostgREST/postgrest/releases/download/v16.5/postgrest-v16.5-linux-static-x86-64.tar.xz",
        "5099e7ada38f9f6846cd87c14c5f158b7c165f1e9959665ad412e61f4dceba95",
    ),
    "realtime.tar.gz": (
        "https://codeload.github.com/supabase/realtime/tar.gz/refs/tags/v2.196.3",
        "649a465e76582f50bab04b18209b6b63767dc9e821cb3dda14a532cf903c6ed6",
    ),
    "chromium.zip": (
        "https://storage.googleapis.com/chrome-for-testing-public/149.0.7827.55/linux64/chrome-headless-shell-linux64.zip",
        "410c9407d5de3fea80d9398666be06f2aa09154a3fa7b327dc254e336bb4c4b7",
    ),
}
# Linux amd64 layers from supabase/postgres:17.11.0.003 and supabase/storage-api:v1.112.51.
POSTGRES_LAYER = "18ff32a540b1c77f709bdf0bc8b8d369df286a872dc9f37848c5105eeb4682af"
STORAGE_SYSTEM = [
    "da0a1c98e295b19bf90c5840431e659b00b7b814a34fb0f154b38040131cf2a1",
    "6552301a1cc5670f013ee7c1c3e6bdf50028b36ba3f169ab25fc9e909583855e",
]
STORAGE_APP = [
    "94077eb74a3615a3dbeb7b341b2dd867a594be56bac08b6620d4a24c9d66f1e6",
    "a4f04f22564000fbe624f10a2f166056e66d4f8d1a4c309b490f94c3b4f9daaa",
    "d8f4f2eb05fbbd66996a4830208f764c3dd87eb1fdbfb7d22f7632c9059a09a1",
    "24dd7e884a3cae9ae4237afc39172c6af63c1aed2d4c59f49568e35f7c166aac",
]
MODELS = {
    "Xenova/modnet": ("fa2fa546052fba4c08921230a26cc69a333fca12", {
        "model.onnx": "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9",
    }),
    "Xenova/slimsam-77-uniform": ("5850ab45f587c112167512ffef949107115e26a0", {
        "vision_encoder.onnx": "9f8433273a6750b587779baa0cf5508111001bf7e7acfcf585d370139fd366d0",
        "prompt_encoder_mask_decoder.onnx": "f4514391764fbd56e08e119060d874ecd7d52994bfb1968af159e12d4943b5bb",
    }),
    "onnx-community/BiRefNet_lite-ONNX": ("de15b22ba131738a16dff04aab8bdf8dc32e3ac1", {
        "model_fp16.onnx": "d39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402",
    }),
}
# Change this when the expected installation layout changes.
INSTALL_REVISION = "1"


def checksum(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def download(url, target, sha256=None, headers=None):
    if target.is_file() and (not sha256 or checksum(target) == sha256):
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    print(f"Downloading {target.name}", flush=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as stream:
        temporary = Path(stream.name)
        try:
            request = Request(url)
            for header, value in (headers or {}).items():
                request.add_unredirected_header(header, value)
            with urlopen(request, timeout=90) as response:
                shutil.copyfileobj(response, stream)
            stream.close()
            if not temporary.stat().st_size or (sha256 and checksum(temporary) != sha256):
                raise ValueError(f"Download failed integrity verification for {target.name}")
            temporary.replace(target)
        finally:
            temporary.unlink(missing_ok=True)
    return target


def image_layers(repository, digests):
    missing = [d for d in digests if not (DOWNLOADS / (d + ".tgz")).is_file()]
    headers = {}
    if missing or any(checksum(DOWNLOADS / (d + ".tgz")) != d for d in digests if d not in missing):
        query = urlencode({"service": "registry.docker.io", "scope": f"repository:{repository}:pull"})
        with urlopen("https://auth.docker.io/token?" + query, timeout=30) as response:
            headers = {"Authorization": "Bearer " + json.load(response)["token"]}
    for digest in digests:
        url = f"https://registry-1.docker.io/v2/{repository}/blobs/sha256:{digest}"
        yield download(url, DOWNLOADS / (digest + ".tgz"), digest, headers)


def extract(archive, destination, *args):
    subprocess.run(
        ["tar", "--no-same-owner", "--no-same-permissions", "-xf", archive, "-C", destination, *args],
        check=True,
    )
    for directory, _, _ in os.walk(destination):
        path = Path(directory)
        path.chmod(path.stat().st_mode | 0o700)


def install(name, identity, unpack):
    target = RUNTIME / name
    marker = target / ".kebu-install"
    identity = INSTALL_REVISION + "\n" + identity
    if marker.is_file() and marker.read_text() == identity:
        return
    print(f"Installing {name}", flush=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=f"{target.name}-", dir=RUNTIME) as staging:
        staged = Path(staging) / target.name
        staged.mkdir()
        unpack(staged)
        (staged / ".kebu-install").write_text(identity)
        if target.exists():
            shutil.rmtree(target)
        staged.rename(target)


def setup():
    if platform.system() != "Linux" or platform.machine() != "x86_64" or os.geteuid() == 0:
        raise SystemExit("The pinned harness requires non-root Linux x86-64.")
    for program in ("bwrap", "tar", "unzip", "openssl", "curl"):
        if not shutil.which(program):
            raise SystemExit(f"Install {program} to run the local harness.")
    subprocess.run(["bwrap", "--die-with-parent", "--ro-bind", "/", "/", "--", "/usr/bin/true"], check=True)
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    with (RUNTIME / "setup.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name in ("auth", "postgrest", "realtime", "chromium"):
            archive_name = name + {"auth": ".tar.xz", "postgrest": ".tar.xz",
                                   "realtime": ".tar.gz", "chromium": ".zip"}[name]
            url, digest = RELEASES[archive_name]

            def unpack(dest):
                archive = download(url, DOWNLOADS / archive_name, digest)
                if name == "chromium":
                    subprocess.run(["unzip", "-q", archive, "-d", dest], check=True)
                else:
                    args = ["--strip-components=1"] if name == "realtime" else []
                    extract(archive, dest, *args)

            install(name, digest, unpack)
        install("postgres", POSTGRES_LAYER, lambda dest: extract(
            next(image_layers("supabase/postgres", [POSTGRES_LAYER])), dest, "nix"
        ))

        def unpack_storage(dest):
            for archive in image_layers("supabase/storage-api", STORAGE_SYSTEM):
                extract(archive, dest, "--exclude=dev/*", "--exclude=.wh.*", "--exclude=*/.wh.*")
            for archive in image_layers("supabase/storage-api", STORAGE_APP):
                extract(archive, dest, "app")
            for directory in ("objects", "proc", "dev"):
                (dest / directory).mkdir(exist_ok=True)

        install("storage", "\n".join(STORAGE_SYSTEM + STORAGE_APP), unpack_storage)
        for repo, (revision, weights) in MODELS.items():
            def unpack_model(dest):
                files = {"config.json": None, "preprocessor_config.json": None}
                files.update({f"onnx/{file}": sha for file, sha in weights.items()})
                for file, sha in files.items():
                    download(f"https://huggingface.co/{repo}/resolve/{revision}/{file}", dest / file, sha)

            install("models/" + repo, revision, unpack_model)
        launcher = ROOT / "scripts/local-runtime-launcher.sh"
        bin_dir = RUNTIME / "bin"
        bin_dir.mkdir(exist_ok=True)
        for program in ("postgres", "pg_ctl", "initdb", "psql", "storage"):
            target = bin_dir / program
            shutil.copyfile(launcher, target)
            target.chmod(0o755)
    print(f"Local runtime ready in {RUNTIME}")


if __name__ == "__main__":
    setup()
