"""model3d: a 3D model (GLB) from one picture. microsoft/TRELLIS.2-4B with its own reference code, pinned.

ComfyUI has no native TRELLIS.2 node, so this kind runs the reference code (microsoft/TRELLIS.2, pinned commit)
the way its card shows: Trellis2ImageTo3DPipeline.from_pretrained -> pipeline.run(image)[0] -> mesh.simplify(16777216).

Two licence changes against the reference, both checked 2026-12-07:
- pipeline.json names briaai/RMBG-2.0 for the background cut: CC BY-NC 4.0 (refused). The pinned config here uses
  ZhengPeng7/BiRefNet (MIT), which is also the default of trellis2/pipelines/rembg/BiRefNet.py.
- The reference GLB export (o_voxel.postprocess.to_glb) bakes textures with nvdiffrast, whose licence says
  "only may be used or intended for use non-commercially ... for research or evaluation purposes only".
  So nvdiffrast is NOT installed; a guard module raises if anything calls it, and the GLB is made by bake_vertex_glb():
  the same cumesh clean-up and flex_gemm trilinear attribute sampling as to_glb, but sampled at the mesh's vertices
  (glTF COLOR_0, linear) instead of texels. Lower colour detail than a 4096 texture; no non-commercial code.

Pure, GPU-free parts (tests/test_model3d.py): picture_type(), pinned_pipeline_args(), install_nvdiffrast_guard(),
srgb_to_linear(), glb_arrays(), write_glb(), read_glb().
"""
import asyncio
import json
import pathlib
import struct
import sys
import time
import types

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from common import MODELS_DIR, BadRequest, load_kind, make_app  # noqa: E402
from kinds.picture import Request, answer, modal, new_seed, read_json, weight_dir  # noqa: E402

KEY = "model3d"
KIND = load_kind(KEY)

# ---- pinned stack (checked 2026-12-07) -------------------------------------------------------------
TRELLIS_REPO = "https://github.com/microsoft/TRELLIS.2"
TRELLIS_COMMIT = "75fbf0183001ed9876c8dbb35de6b68552ee08bd"   # main, pushed 2026-07-10; LICENSE MIT
CUMESH = ("https://github.com/JeffreyXiang/CuMesh", "12289e1062f0603f2f0d0771b02e1395d247f26f")      # MIT
FLEXGEMM = ("https://github.com/JeffreyXiang/FlexGEMM", "6dd94a859c26ee8246888502eada3dd8ad85532e")  # MIT
UTILS3D = "git+https://github.com/EasternJournalist/utils3d.git@9a4eb15e4021b67b12c460c7057d642626897ec8"  # setup.sh pin
CUDA_IMAGE = "nvidia/cuda:12.4.1-devel-ubuntu22.04"   # card: "CUDA Toolkit ... Recommended version is 12.4"
PYTHON = "3.10"                                       # setup.sh: conda create -n trellis2 python=3.10
TORCH = ["torch==2.6.0", "torchvision==0.21.0"]       # setup.sh: torch==2.6.0 torchvision==0.21.0 cu124
TORCH_INDEX = "https://download.pytorch.org/whl/cu124"
FLASH_ATTN = ("https://github.com/Dao-AILab/flash-attention/releases/download/v2.7.3/"
              "flash_attn-2.7.3+cu12torch2.6cxx11abiFALSE-cp310-cp310-linux_x86_64.whl")  # setup.sh: flash-attn==2.7.3
PY_PINS = [
    "numpy==1.26.4", "opencv-python-headless==4.10.0.84", "trimesh==4.5.3", "transformers==4.57.1",
    "kornia==0.8.1", "timm==1.0.22", "imageio==2.37.0", "imageio-ffmpeg==0.6.0", "easydict==1.13",
    "zstandard==0.23.0", "plyfile==1.1", "einops==0.8.1", "huggingface_hub==0.36.0", "safetensors==0.6.2",
    "tqdm==4.67.1", "ninja==1.11.1.4", "pillow==11.3.0", "scipy==1.15.3", "fastapi[standard]==0.115.12",
]
CUDA_ARCHS = "8.0;8.6;8.9;9.0"   # A100, A10, L4/L40S, H100: built once, runs on any of them
# GPU (kinds.d): L4 24 GB, the smallest Modal GPU meeting the card's "at least 24GB of memory" (A10 is also 24 GB
# but costs more per second). If the first run runs out of memory at 1024_cascade, "L40S" (48 GB) is the one-word change.
SCALEDOWN_S = 120                # contract: 60-120 s; the pipeline takes long to load
STARTUP_S = 1800                 # first run fetches ~17 GB into the volume
HF_SECRET = "di-create-hf"       # HF_TOKEN of an account approved for the gated DINOv3 repo

PIPELINE_TYPE = "1024_cascade"   # pipeline.json default_pipeline_type; card: 1024^3 ~17 s on H100
NVDIFFRAST_LIMIT = 16777216      # card example: mesh.simplify(16777216)
GLB_FACES = 500_000              # final face count of the GLB (about 13 MB with normals and colours)
AABB = ((-0.5, -0.5, -0.5), (0.5, 0.5, 0.5))  # card example to_glb(aabb=...)


# ---- pure part -----------------------------------------------------------------------------------
def picture_type(raw):
    """'png' | 'jpeg' | 'webp' from the file's first bytes, or BadRequest (check_request only saw the mime)."""
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "webp"
    raise BadRequest("Use a PNG, JPEG or WEBP picture.")


def part(kind, repo_id):
    """The pinned entry of the main model or one of its parts, by repo id."""
    for entry in [kind["model"], *kind["model"].get("parts", [])]:
        if entry["id"] == repo_id:
            return {"repo": entry["id"], "revision": entry["revision"], "files": entry.get("files")}
    raise KeyError(f"{repo_id} is not pinned in kinds.d/{kind['key']}.json")


def pinned_pipeline_args(config, kind=KIND, root=MODELS_DIR):
    """pipeline.json rewritten so every model loads from its pinned folder in the volume, nothing from the Hub.

    Model paths become relative to root (Pipeline.from_pretrained tries f"{path}/{v}" first);
    the picture-feature and background-cut models become absolute folders. Unknown repos fail loudly.
    """
    cfg = json.loads(json.dumps(config))
    args = cfg["args"]
    main = part(kind, kind["model"]["id"])
    for name, path in args["models"].items():
        if path.startswith("ckpts/"):
            args["models"][name] = str(weight_dir(main, "")).lstrip("/") + "/" + path
        else:
            owner, repo, rest = path.split("/", 2)
            args["models"][name] = str(weight_dir(part(kind, f"{owner}/{repo}"), "")).lstrip("/") + "/" + rest
    args["image_cond_model"]["args"]["model_name"] = str(weight_dir(part(kind, "facebook/dinov3-vitl16-pretrain-lvd1689m"), root))
    if args["rembg_model"]["name"] != "BiRefNet":
        raise ValueError(f"unexpected background model class {args['rembg_model']['name']}")
    args["rembg_model"]["args"]["model_name"] = str(weight_dir(part(kind, "ZhengPeng7/BiRefNet"), root))
    return cfg


class _Refused(types.ModuleType):
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        raise RuntimeError("nvdiffrast is not installed here: its licence allows research or evaluation use only.")


def install_nvdiffrast_guard(modules=None):
    """o_voxel/__init__ imports postprocess, which imports nvdiffrast at the top (only to_glb uses it).
    Put a module there that imports fine and raises on any use, so the non-commercial code is never needed."""
    modules = sys.modules if modules is None else modules
    top, sub = _Refused("nvdiffrast"), _Refused("nvdiffrast.torch")
    top.__dict__["torch"] = sub
    modules.setdefault("nvdiffrast", top)
    modules.setdefault("nvdiffrast.torch", sub)
    return modules["nvdiffrast.torch"]


def srgb_to_linear(c):
    """sRGB 0..1 to linear 0..1 (IEC 61966-2-1). glTF COLOR_0 is linear; to_glb's baseColorTexture is sRGB."""
    import numpy as np  # noqa: PLC0415

    c = np.clip(np.asarray(c, dtype=np.float32), 0.0, 1.0)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def glb_arrays(vertices, normals, attrs, layout):
    """Per-vertex arrays for write_glb from TRELLIS.2 attributes (base_color, metallic, roughness, alpha in 0..1).

    Axes as in o_voxel.postprocess.to_glb: swap Y and Z, negate the new Z. Returns (pos, nrm, rgba8, metallic, roughness).
    """
    import numpy as np  # noqa: PLC0415

    pos = np.array(vertices, dtype=np.float32, copy=True)
    nrm = np.array(normals, dtype=np.float32, copy=True)
    pos[:, 1], pos[:, 2] = pos[:, 2].copy(), -pos[:, 1]
    nrm[:, 1], nrm[:, 2] = nrm[:, 2].copy(), -nrm[:, 1]
    lengths = np.linalg.norm(nrm, axis=1, keepdims=True)
    nrm = np.where(lengths > 1e-12, nrm / np.maximum(lengths, 1e-12), np.array([0, 0, 1], np.float32))
    attrs = np.asarray(attrs, dtype=np.float32)
    rgb = srgb_to_linear(attrs[:, layout["base_color"]])
    rgba = np.concatenate([np.round(rgb * 255), np.full((len(rgb), 1), 255.0)], axis=1).astype(np.uint8)
    metallic = float(np.clip(attrs[:, layout["metallic"]].mean(), 0, 1)) if len(attrs) else 0.0
    roughness = float(np.clip(attrs[:, layout["roughness"]].mean(), 0, 1)) if len(attrs) else 1.0
    return pos, nrm, rgba, metallic, roughness


def write_glb(pos, nrm, rgba, faces, metallic, roughness):
    """One-mesh glTF 2.0 binary (spec: registry.khronos.org/glTF/specs/2.0): POSITION, NORMAL, COLOR_0, uint32 indices."""
    import numpy as np  # noqa: PLC0415

    pos = np.ascontiguousarray(pos, dtype="<f4")
    nrm = np.ascontiguousarray(nrm, dtype="<f4")
    rgba = np.ascontiguousarray(rgba, dtype=np.uint8)
    idx = np.ascontiguousarray(faces, dtype="<u4").reshape(-1)
    n = len(pos)
    if not (len(nrm) == len(rgba) == n) or n == 0 or len(idx) == 0 or idx.max() >= n:
        raise ValueError("mesh arrays do not match")
    blobs = [pos.tobytes(), nrm.tobytes(), rgba.tobytes(), idx.tobytes()]  # each a multiple of 4 bytes
    views, offset = [], 0
    for i, blob in enumerate(blobs):
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(blob), "target": 34963 if i == 3 else 34962}
        views.append(view)
        offset += len(blob)
    gltf = {
        "asset": {"version": "2.0", "generator": "di-create model3d (TRELLIS.2-4B)"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2}, "indices": 3,
                                    "material": 0, "mode": 4}]}],
        "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": round(metallic, 4),
                                                "roughnessFactor": round(roughness, 4)}, "doubleSided": True}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": n, "type": "VEC3",
             "min": pos.min(axis=0).tolist(), "max": pos.max(axis=0).tolist()},
            {"bufferView": 1, "componentType": 5126, "count": n, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5121, "normalized": True, "count": n, "type": "VEC4"},
            {"bufferView": 3, "componentType": 5125, "count": len(idx), "type": "SCALAR"},
        ],
        "bufferViews": views,
        "buffers": [{"byteLength": offset}],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    binary = b"".join(blobs)
    total = 12 + 8 + len(js) + 8 + len(binary)
    return (struct.pack("<4sII", b"glTF", 2, total) + struct.pack("<I4s", len(js), b"JSON") + js
            + struct.pack("<I4s", len(binary), b"BIN\x00") + binary)


def read_glb(data):
    """(json dict, bin bytes) of a GLB; ValueError when the container is malformed."""
    magic, version, total = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or total != len(data):
        raise ValueError("not a glTF 2.0 binary")
    jlen, jtype = struct.unpack_from("<I4s", data, 12)
    blen, btype = struct.unpack_from("<I4s", data, 20 + jlen)
    if jtype != b"JSON" or btype != b"BIN\x00" or 28 + jlen + blen != total or jlen % 4 or blen % 4:
        raise ValueError("bad GLB chunks")
    return json.loads(data[20:20 + jlen]), data[28 + jlen:28 + jlen + blen]


# ---- GPU side (runs only in the Modal container) -------------------------------------------------
def ensure_weights_3d(kind, volume):
    """Every pinned repo once into the volume (<root>/hf/<repo>/<revision>), then Hub access off."""
    import os  # noqa: PLC0415

    from huggingface_hub import snapshot_download  # noqa: PLC0415

    fetched = False
    for entry in [kind["model"], *kind["model"].get("parts", [])]:
        p = part(kind, entry["id"])
        target = pathlib.Path(weight_dir(p))
        done = target / ".di-complete"
        if not done.exists():
            snapshot_download(p["repo"], revision=p["revision"], local_dir=str(target), allow_patterns=p["files"],
                              token=os.environ.get("HF_TOKEN"))
            done.write_text(p["revision"])
            fetched = True
    if fetched:
        volume.commit()
    import huggingface_hub.constants  # noqa: PLC0415

    os.environ["HF_HUB_OFFLINE"] = "1"
    huggingface_hub.constants.HF_HUB_OFFLINE = True   # read once at import; set both so a stray download fails loudly


def load_pipeline(kind):
    install_nvdiffrast_guard()
    from trellis2.pipelines import Trellis2ImageTo3DPipeline  # noqa: PLC0415

    main = pathlib.Path(weight_dir(part(kind, kind["model"]["id"])))
    cfg = pinned_pipeline_args(json.loads((main / "pipeline.json").read_text()), kind)
    out = pathlib.Path(MODELS_DIR, "di", KEY, f"pipeline-{kind['model']['revision'][:12]}.json")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(cfg))
    pipeline = Trellis2ImageTo3DPipeline.from_pretrained(MODELS_DIR, config_file=str(out.relative_to(MODELS_DIR)))
    pipeline.cuda()
    return pipeline


def bake_vertex_glb(mesh, faces_target=GLB_FACES):
    """to_glb's clean-up (cumesh, non-remesh branch) and attribute sampling (flex_gemm), at vertices, no nvdiffrast."""
    import cumesh  # noqa: PLC0415
    import torch  # noqa: PLC0415
    from flex_gemm.ops.grid_sample import grid_sample_3d  # noqa: PLC0415

    aabb = torch.tensor(AABB, dtype=torch.float32, device="cuda")
    voxel = torch.as_tensor(mesh.voxel_size, dtype=torch.float32, device="cuda").reshape(-1).expand(3)
    grid = ((aabb[1] - aabb[0]) / voxel).round().int()
    vertices, faces = mesh.vertices.cuda(), mesh.faces.cuda()
    cm = cumesh.CuMesh()
    cm.init(vertices, faces)
    cm.fill_holes(max_hole_perimeter=3e-2)
    vertices, faces = cm.read()
    bvh = cumesh.cuBVH(vertices, faces)
    for target in (faces_target * 3, faces_target):
        cm.simplify(target, verbose=False)
        cm.remove_duplicate_faces()
        cm.repair_non_manifold_edges()
        cm.remove_small_connected_components(1e-5)
        cm.fill_holes(max_hole_perimeter=3e-2)
    cm.unify_face_orientations()
    out_v, out_f = cm.read()
    cm.compute_vertex_normals()
    out_n = cm.read_vertex_normals()
    _, face_id, uvw = bvh.unsigned_distance(out_v, return_uvw=True)   # back onto the full-detail surface
    surface = (vertices[faces[face_id.long()]] * uvw.unsqueeze(-1)).sum(dim=1)
    coords, feats = mesh.coords.cuda(), mesh.attrs.cuda()
    attrs = grid_sample_3d(
        feats, torch.cat([torch.zeros_like(coords[:, :1]), coords], dim=-1),
        shape=torch.Size([1, feats.shape[1], *grid.tolist()]),
        grid=((surface - aabb[0]) / voxel).reshape(1, -1, 3), mode="trilinear",
    ).reshape(-1, feats.shape[1])
    pos, nrm, rgba, metallic, roughness = glb_arrays(
        out_v.cpu().numpy(), out_n.cpu().numpy(), attrs.float().cpu().numpy(), mesh.layout)
    return write_glb(pos, nrm, rgba, out_f.cpu().numpy(), metallic, roughness)


def model3d_image(modal):
    here = pathlib.Path(__file__).resolve().parents[1]
    build = "pip install --no-deps --no-build-isolation"
    clone = "git clone {0} {1} && git -C {1} checkout {2} && git -C {1} submodule update --init --recursive"
    return (
        modal.Image.from_registry(CUDA_IMAGE, add_python=PYTHON)
        .apt_install("git", "build-essential", "ninja-build", "libgl1", "libglib2.0-0")
        .pip_install(*TORCH, index_url=TORCH_INDEX)
        .pip_install(*PY_PINS)
        .pip_install(FLASH_ATTN, UTILS3D)
        .env({"TORCH_CUDA_ARCH_LIST": CUDA_ARCHS, "CUDA_HOME": "/usr/local/cuda", "MAX_JOBS": "8"})
        .run_commands(
            clone.format(CUMESH[0], "/opt/CuMesh", CUMESH[1]) + f" && {build} /opt/CuMesh",
            clone.format(FLEXGEMM[0], "/opt/FlexGEMM", FLEXGEMM[1]) + f" && {build} /opt/FlexGEMM",
            clone.format(TRELLIS_REPO, "/opt/TRELLIS.2", TRELLIS_COMMIT) + f" && {build} /opt/TRELLIS.2/o-voxel",
        )
        .env({"PYTHONPATH": "/opt/TRELLIS.2", "ATTN_BACKEND": "flash_attn", "OPENCV_IO_ENABLE_OPENEXR": "1",
              "PYTORCH_CUDA_ALLOC_CONF": "expandable_segments:True", "HF_HUB_DISABLE_TELEMETRY": "1"})
        .add_local_dir(str(here / "kinds.d"), "/root/kinds.d")
        .add_local_python_source("common", "kinds")
    )


if modal is not None:
    app, volume = make_app()

    @app.cls(image=model3d_image(modal), gpu=KIND["gpu"], volumes={MODELS_DIR: volume},
             secrets=[modal.Secret.from_name(HF_SECRET)], timeout=KIND["timeout_s"],
             startup_timeout=STARTUP_S, scaledown_window=SCALEDOWN_S,
             max_containers=int(KIND.get("max_containers", 2)))
    class Model3d:
        @modal.enter()
        def start(self):
            ensure_weights_3d(KIND, volume)
            self.pipeline = load_pipeline(KIND)

        def make(self, prompt, raw, mime, options):
            import io  # noqa: PLC0415

            from PIL import Image, ImageOps  # noqa: PLC0415

            picture_type(raw)
            try:
                image = ImageOps.exif_transpose(Image.open(io.BytesIO(raw)))
                image.load()
            except Exception as exc:  # noqa: BLE001
                raise BadRequest("The picture could not be read.") from exc
            seed = new_seed() % (2**31)
            started = time.monotonic()
            try:
                mesh = self.pipeline.run(image, seed=seed, pipeline_type=PIPELINE_TYPE)[0]
            except ValueError as exc:   # preprocess_image: np.min of an empty mask when the cut leaves nothing
                if "zero-size array" in str(exc):
                    raise BadRequest("No object found in the picture; use one with a clear subject.") from exc
                raise
            mesh.simplify(NVDIFFRAST_LIMIT)
            glb = bake_vertex_glb(mesh)
            print(f"model3d: {time.monotonic() - started:.1f} s, {len(glb)} bytes", file=sys.stderr)
            return glb, KIND["output"], f"seed {seed}; colours per vertex, one metal/roughness value for the whole model"

        @modal.fastapi_endpoint(method="POST", label=KIND["endpoint"], requires_proxy_auth=True)
        async def web(self, request: Request):
            return await asyncio.to_thread(answer, KIND, await read_json(request), self.make)
