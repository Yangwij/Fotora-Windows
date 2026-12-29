"""One local still photo per process. No output files or persistent scene cache."""
import sys, os, struct, threading, ctypes
from pathlib import Path
from ctypes import wintypes
out = sys.stdout.buffer
sys.stdout = sys.stderr

def watch_parent():
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.OpenProcess.restype = wintypes.HANDLE
    k.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    handle = k.OpenProcess(0x100000, False, int(sys.argv[1]))
    if not handle or k.WaitForSingleObject(handle, 0xffffffff) == 0:
        os._exit(0)

threading.Thread(target=watch_parent, daemon=True).start()
from PIL import Image, ImageOps
import pillow_heif
pillow_heif.register_heif_opener()
import numpy as np
import torch
import gsplat_cuda, gsplat
from types import ModuleType
# The stock loader imports the compiler toolchain even for a prebuilt module.
# Use the bundled, ABI-matched extension without JIT or a writable install tree.
backend = ModuleType("gsplat.cuda._backend")
backend._C = gsplat_cuda
sys.modules[backend.__name__] = backend
sys.modules["gsplat.csrc"] = gsplat_cuda
gsplat.csrc = gsplat_cuda
from sharp.cli.predict import predict_image, create_predictor, PredictorParams
from sharp.utils.gsplat import GSplatRenderer
from sharp.utils.io import convert_focallength
torch.set_num_threads(6)

def read_cover(path):
    with Image.open(path) as src:
        # MPO frame zero is the original JPEG. Other entries can be auxiliary
        # images. pillow_heif opens HEIF at its designated primary image.
        if src.format == "MPO":
            src.seek(0)
        elif src.format != "HEIF" and (getattr(src, "is_animated", False)
                                      or src.format in ("MPEG","FLI")):
            raise ValueError("Only still images are supported")
        f35 = src.getexif().get_ifd(34665).get(41989, 30) or 30
        photo = ImageOps.exif_transpose(src).convert("RGB")
        if min(photo.size) < 2:
            raise ValueError("Invalid image")
        # Downsample only large originals before transfer to the 6 GB device.
        photo.thumbnail((4096,4096),Image.Resampling.LANCZOS)
        w,h = photo.size
        f = float(convert_focallength(w,h,float(f35)))
        return np.asarray(photo),w,h,f

@torch.no_grad()
def predict(path):
    image,w,h,f = read_cover(path)
    model = create_predictor(PredictorParams())
    model.load_state_dict(torch.load(sys.argv[3],map_location="cpu",weights_only=True,mmap=True))
    model.eval().half().cuda()
    def forward(x,d):
        with torch.autocast("cuda",dtype=torch.float16):
            y=model(x,d)
        return type(y)(*(v.float() for v in y))
    scene=predict_image(forward,image,f,torch.device("cuda"))
    return scene,w,h,f

@torch.no_grad()
def main():
    scene,w,h,f=predict(Path(sys.argv[2]))
    torch.cuda.empty_cache()
    focus=scene.mean_vectors[0,:,2].median().item()
    from sharp.utils.camera import TrajectoryParams, compute_max_offset
    limit=float(compute_max_offset(scene,TrajectoryParams(max_zoom=0.38),(w,h),f)[2])
    renderer=GSplatRenderer(color_space="linearRGB")
    K=torch.eye(4,device="cuda")[None]
    V=torch.eye(4,device="cuda")[None]
    while True:
        packet=sys.stdin.buffer.read(28)
        if len(packet)!=28:break
        x,y,a,b,z,ax,ay=struct.unpack("<ffIIfff",packet)
        if not (0<=z<=1 and abs(x)<=1 and abs(y)<=1 and 1<=a<=1920 and 1<=b<=1920):
            raise ValueError("Invalid camera")
        radius=(w*h)**0.5 * .009 * 1.05  # shared image-plane displacement on both axes
        dx,dy=x*radius,y*radius
        travel=z*limit
        V[0,2,3]=-travel
        V[0,0,3]=(dx*(focus-travel)-ax*w*0.5*travel)/f
        V[0,1,3]=(dy*(focus-travel)-ay*h*0.5*travel)/f
        K[0,0,0]=f*a/w
        K[0,1,1]=f*b/h
        K[0,0,2]=(w/2-dx)*a/w
        K[0,1,2]=(h/2-dy)*b/h
        rgb=renderer(scene,V,K,a,b).color[0].permute(1,2,0)
        rgba=torch.empty((b,a,4),device="cuda",dtype=torch.uint8)
        rgba[:,:,:3]=(rgb.clamp(0,1)*255).round()
        rgba[:,:,3]=255
        out.write(memoryview(rgba.cpu().numpy()).cast("B"))
        out.flush()
main()
