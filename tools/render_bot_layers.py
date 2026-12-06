"""Zbot 5.2 Pure Plush Ink 12-Character Blender 5.1 Cycles Renderer (v2 — Ultra-Clean Luxury Velvet Cashmere).
Eliminates ALL mottled/dirty surface noise on Buddy/Moss/Cloud:
- Pure clean pigment albedo (zero dark blotchy noise ramp) + warm Subsurface Scattering (0.24) + 8 diffuse bounces
- Ultra-fine silky brand-new velvet cashmere fuzz (root_r=0.0024, hair_len=0.015, low brownian=0.0025, bump=0.02)
- Gentle clean eye dimples (depth=0.030) so faces look fresh, bright, spotless, and adorable!
- Keeps Soot's iconic crisp fluffy long hair silhouette across 4 high-contrast gallery colorways!
"""
import math
from pathlib import Path

import bpy
from mathutils import Euler, Vector

import os, sys, json
SCRATCH_DIR = Path(os.environ.get("ZBOT_RENDER_OUT", str(Path(__file__).resolve().parent / "render-out")))
SCRATCH_DIR.mkdir(parents=True, exist_ok=True)


def srgb_to_linear(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    def lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), 1.0)


def reset_scene(res: int = 512, samples: int = 48) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.014
    sc.cycles.use_denoising = True
    sc.cycles.denoiser = "OPENIMAGEDENOISE"
    sc.cycles.max_bounces = 10
    sc.cycles.diffuse_bounces = 8
    sc.cycles.glossy_bounces = 3
    sc.cycles.transparent_max_bounces = 8

    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "8"

    sc.view_settings.view_transform = "AgX"
    try:
        sc.view_settings.look = "AgX - Punchy"
    except Exception:
        sc.view_settings.look = "None"
    sc.view_settings.exposure = 0.16

    world = bpy.data.worlds.new("StudioWorld")
    sc.world = world
    nt = world.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.88, 0.90, 0.94, 1.0)
    bg.inputs["Strength"].default_value = 0.68
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    def add_area(name: str, loc, target=(0.0, 0.0, 0.0), energy: float = 150.0, size: float = 3.0, color=(1.0, 1.0, 1.0), glossy: bool = False):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        ld.shape = "DISK"
        lo = bpy.data.objects.new(name, ld)
        sc.collection.objects.link(lo)
        lo.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        lo.visible_glossy = glossy
        return lo

    # Bright, clean, gallery-soft studio wrap lighting (eliminates dark muddy crevices in plush!)
    add_area("KeyLight", (-2.2, -3.8, 3.4), (0, 0, 0), energy=215.0, size=3.8, color=(1.0, 0.995, 0.985), glossy=False)
    add_area("FillLight", (3.0, -3.4, 1.5), (0, 0, 0), energy=125.0, size=4.4, color=(0.97, 0.985, 1.0), glossy=False)
    add_area("RimLight", (0.0, 2.8, 3.4), (0, 0, 0), energy=300.0, size=4.0, color=(0.96, 0.98, 1.0), glossy=True)
    add_area("FloorBounce", (0.0, -1.8, -2.6), (0, 0, 0), energy=105.0, size=4.8, color=(1.0, 0.99, 0.97), glossy=False)
    add_area("SingleCatchLight", (1.25, -4.2, 2.15), (0, 0, 0), energy=72.0, size=0.34, color=(1.0, 1.0, 1.0), glossy=True)

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 95.0
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    sc.collection.objects.link(cam_obj)
    sc.camera = cam_obj


def fit_camera_to_scene(fill_ratio: float = 0.82, extra_pad: float = 0.0) -> None:
    bpy.context.view_layer.update()
    xs, ys, zs = [], [], []
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        for corner in obj.bound_box:
            w = obj.matrix_world @ Vector(corner)
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
    cx = 0.5 * (min(xs) + max(xs))
    cy = 0.5 * (min(ys) + max(ys))
    cz = 0.5 * (min(zs) + max(zs))
    span_x = (max(xs) - min(xs)) + extra_pad * 2.0
    span_z = (max(zs) - min(zs)) + extra_pad * 2.0
    span = max(span_x, span_z)
    cam = bpy.context.scene.camera
    fov = 2.0 * math.atan(cam.data.sensor_width / (2.0 * cam.data.lens))
    dist = (span / (2.0 * fill_ratio)) / math.tan(fov / 2.0) + (max(ys) - min(ys)) * 0.45
    cam.location = Vector((cx, cy - dist, cz + span * 0.015))
    direction = Vector((cx, cy, cz)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def make_clean_velvet_mat(name: str, hex_color: str, sheen_tint: str = "#FFFFFF", sss: float = 0.24):
    """Spotless, brand-new luxury velvet/cashmere shader: pure clean pigment, zero blotchy dirt noise, soft backlit subsurface glow!"""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    base_col = srgb_to_linear(hex_color)
    # Pure uniform clean pigment (no dark dirty noise patches!)
    bsdf.inputs["Base Color"].default_value = base_col
    bsdf.inputs["Roughness"].default_value = 0.86
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.08
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.92
        bsdf.inputs["Sheen Roughness"].default_value = 0.44
        bsdf.inputs["Sheen Tint"].default_value = srgb_to_linear(sheen_tint)
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = sss
        bsdf.inputs["Subsurface Scale"].default_value = 0.038

    # Ultra-fine whisper micro-grain (strength=0.018) just for cashmere tactility, ZERO muddy pockets
    tc = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 260.0
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.018
    bump.inputs["Distance"].default_value = 0.002
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_clean_button_eye_mat(name: str):
    """Crisp satin-velvet espresso-ink eye with clean single soft sheen (zero dirty fuzz)."""
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = srgb_to_linear("#161822")
    bsdf.inputs["Roughness"].default_value = 0.34
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.32
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.18
        bsdf.inputs["Coat Roughness"].default_value = 0.10
    return mat


def make_soot_eye_mat(name: str):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sub = nt.nodes.new("ShaderNodeVectorMath")
    sub.operation = "SUBTRACT"
    sub.inputs[1].default_value = (0.5, 0.5, 0.5)
    nt.links.new(tc.outputs["Generated"], sub.inputs[0])
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(sub.outputs["Vector"], sep.inputs["Vector"])
    comb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep.outputs["X"], comb.inputs["X"])
    nt.links.new(sep.outputs["Z"], comb.inputs["Y"])
    vlen = nt.nodes.new("ShaderNodeVectorMath")
    vlen.operation = "LENGTH"
    nt.links.new(comb.outputs["Vector"], vlen.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "LINEAR"
    cr.elements[0].position = 0.188
    cr.elements[0].color = srgb_to_linear("#100F14")
    cr.elements[1].position = 0.218
    cr.elements[1].color = srgb_to_linear("#FAF7EE")
    nt.links.new(vlen.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.24
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.40
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.28
        bsdf.inputs["Coat Roughness"].default_value = 0.06
    return mat


def add_fur_particles(obj, count: int, hair_len: float, root_r: float, tip_r: float, brownian: float, random_len: float = 0.22, children: int = 3, rough1: float = 0.003, rough_end: float = 0.005):
    bpy.context.view_layer.objects.active = obj
    ps_mod = obj.modifiers.new(name="PlushFur", type="PARTICLE_SYSTEM")
    pset = ps_mod.particle_system.settings
    pset.type = "HAIR"
    pset.count = count
    pset.hair_length = hair_len
    pset.hair_step = 3
    pset.use_advanced_hair = True
    pset.length_random = random_len
    pset.brownian_factor = brownian
    pset.root_radius = root_r
    pset.tip_radius = tip_r
    pset.radius_scale = 1.0
    pset.distribution = "JIT"
    pset.use_even_distribution = True
    if children > 0:
        pset.child_type = "INTERPOLATED"
        pset.rendered_child_count = children
        pset.child_percent = 100
        pset.roughness_1 = rough1
        pset.roughness_endpoint = rough_end


def union_and_remesh(name: str, objs: list, voxel_size: float = 0.022, smooth_iters: int = 12):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    rem = obj.modifiers.new("VoxelRemesh", "REMESH")
    rem.mode = "VOXEL"
    rem.voxel_size = voxel_size
    rem.use_smooth_shade = True
    bpy.ops.object.modifier_apply(modifier=rem.name)
    sm = obj.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.5
    sm.iterations = smooth_iters
    bpy.ops.object.modifier_apply(modifier=sm.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def sculpt_eye_dimples(obj, centers, rx: float, rz: float, depth: float):
    mesh = obj.data
    for v in mesh.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        if y > 0.0:
            continue
        for cx, _cy, cz in centers:
            dx = (x - cx) / rx
            dz = (z - cz) / rz
            r2 = dx * dx + dz * dz
            if r2 < 2.2:
                v.co.y += depth * math.exp(-r2 * 1.55)
    mesh.update()


EYE_OBJS = []


def add_eye_spheres(positions, radius: float, mat, scale=(1.0, 0.72, 1.03)):
    for x, y, z in positions:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=44, ring_count=28, radius=radius, location=(x, y, z))
        e = bpy.context.active_object
        e.scale = scale
        e.data.materials.append(mat)
        EYE_OBJS.append((e, radius, scale))
        for p in e.data.polygons:
            p.use_smooth = True


def build_soot(body_hex: str, sheen_hex: str, out_name: str, res: int = 512, samples: int = 48):
    """Fluffy Soot Sprite: crisp studio hair strands + spotless pure pigment + expressive big white eyes."""
    reset_scene(res=res, samples=samples)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=0.82, location=(0, 0, 0))
    body = bpy.context.active_object
    body.scale = (1.06, 0.86, 0.96)
    bpy.ops.object.transform_apply(scale=True)
    for p in body.data.polygons:
        p.use_smooth = True
    sss = 0.06 if out_name == "soot" else 0.18
    body.data.materials.append(make_clean_velvet_mat("SootMat", body_hex, sheen_tint=sheen_hex, sss=sss))
    add_fur_particles(body, count=21000, hair_len=0.122, root_r=0.0065, tip_r=0.0020, brownian=0.024, random_len=0.28, children=3, rough1=0.007, rough_end=0.011)
    add_eye_spheres([(-0.27, -0.74, 0.05), (0.27, -0.74, 0.05)], radius=0.20, mat=make_soot_eye_mat("SootEye"), scale=(0.98, 0.70, 1.04))
    fit_camera_to_scene(fill_ratio=0.80, extra_pad=0.11)
    _finish_layers(out_name)


def build_buddy(body_hex: str, sheen_hex: str, out_name: str, res: int = 512, samples: int = 48):
    """Spotless Brand-New Velvet Cashmere Bear Plushie: silky fine peach-fuzz, zero dirty blotches, soft luminous color!"""
    reset_scene(res=res, samples=samples)
    parts = []
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=20, radius=0.80, location=(0, 0, 0.16))
    o = bpy.context.active_object; o.scale = (0.98, 0.80, 1.08); parts.append(o)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=20, radius=0.84, location=(0, 0, -0.24))
    o = bpy.context.active_object; o.scale = (1.04, 0.82, 0.84); parts.append(o)
    for sgn in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=0.33, location=(sgn * 0.88, 0.04, -0.16))
        o = bpy.context.active_object; o.scale = (1.32, 0.72, 0.68); o.rotation_euler = Euler((0, math.radians(sgn * 42), 0), "XYZ"); parts.append(o)
    for sgn in (-1, 1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=0.40, location=(sgn * 0.44, 0.0, -0.70))
        o = bpy.context.active_object; o.scale = (1.02, 0.82, 0.74); parts.append(o)
    body = union_and_remesh("PlushBuddy", parts, voxel_size=0.022, smooth_iters=14)
    # Gentle clean eye seating (depth=0.032 instead of 0.08 -> ZERO bruised dark eye hollows!)
    sculpt_eye_dimples(body, [(-0.28, -0.66, 0.24), (0.28, -0.66, 0.24)], rx=0.135, rz=0.155, depth=0.032)
    body.data.materials.append(make_clean_velvet_mat("CleanVelvetMat", body_hex, sheen_tint=sheen_hex, sss=0.26))
    # Ultra-fine silky cashmere peach-fuzz (thin tidy strands -> velvety soft halo & spotless clean tummy!)
    add_fur_particles(body, count=26000, hair_len=0.015, root_r=0.0024, tip_r=0.0009, brownian=0.0022, random_len=0.22, children=3, rough1=0.0025, rough_end=0.004)
    add_eye_spheres([(-0.28, -0.66, 0.24), (0.28, -0.66, 0.24)], radius=0.132, mat=make_clean_button_eye_mat("BuddyEye"), scale=(0.94, 0.62, 1.12))
    fit_camera_to_scene(fill_ratio=0.82, extra_pad=0.025)
    _finish_layers(out_name)


def build_cloud(body_hex: str, sheen_hex: str, out_name: str, res: int = 512, samples: int = 48):
    """Spotless Brand-New Velvet Cashmere Cloud: pure luminous pigment + silky fine peach-fuzz!"""
    reset_scene(res=res, samples=samples)
    parts = []
    specs = [
        ((0.0, 0.0, 0.24),   (0.66, 0.56, 0.62)),
        ((-0.58, 0.0, -0.10),(0.52, 0.50, 0.44)),
        ((0.58, 0.0, -0.10), (0.52, 0.50, 0.44)),
        ((0.0, 0.0, -0.18),  (0.96, 0.54, 0.40)),
    ]
    for loc, sc in specs:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=18, radius=1.0, location=loc)
        o = bpy.context.active_object; o.scale = sc; parts.append(o)
    body = union_and_remesh("Cloud", parts, voxel_size=0.022, smooth_iters=13)
    sculpt_eye_dimples(body, [(-0.24, -0.56, -0.05), (0.24, -0.56, -0.05)], rx=0.125, rz=0.125, depth=0.026)
    body.data.materials.append(make_clean_velvet_mat("CleanCloudMat", body_hex, sheen_tint=sheen_hex, sss=0.26))
    add_fur_particles(body, count=22000, hair_len=0.014, root_r=0.0022, tip_r=0.0009, brownian=0.0020, random_len=0.22, children=3, rough1=0.0022, rough_end=0.0038)
    add_eye_spheres([(-0.24, -0.56, -0.05), (0.24, -0.56, -0.05)], radius=0.102, mat=make_clean_button_eye_mat("CloudEye"), scale=(0.95, 0.65, 1.08))
    fit_camera_to_scene(fill_ratio=0.82, extra_pad=0.025)
    _finish_layers(out_name)




def _project(pt):
    from bpy_extras.object_utils import world_to_camera_view
    sc = bpy.context.scene
    v = world_to_camera_view(sc, sc.camera, pt)
    return (round(v.x * 100, 2), round((1.0 - v.y) * 100, 2))


def _finish_layers(out_name):
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    eyes = []
    for obj, radius, scale in EYE_OBJS:
        c = obj.matrix_world.translation.copy()
        sx, sy, sz = radius * scale[0], radius * scale[1], radius * scale[2]
        cx, cy = _project(Vector((c.x, c.y - sy, c.z)))
        lx, _ = _project(Vector((c.x - sx, c.y, c.z)))
        rx, _ = _project(Vector((c.x + sx, c.y, c.z)))
        _, ty = _project(Vector((c.x, c.y, c.z + sz)))
        _, by = _project(Vector((c.x, c.y, c.z - sz)))
        eyes.append({"cx": cx, "cy": cy, "rx": round(abs(rx - lx) / 2, 2), "ry": round(abs(by - ty) / 2, 2)})
    eyes.sort(key=lambda e: e["cx"])
    eye_set = {o for o, _r, _s in EYE_OBJS}
    for o in eye_set:
        o.hide_render = True
    sc.render.filepath = str(SCRATCH_DIR / f"{out_name}-body.png")
    bpy.ops.render.render(write_still=True)
    for o in eye_set:
        o.hide_render = False
    for o in sc.objects:
        if o.type == "MESH" and o not in eye_set:
            o.is_holdout = True
    sc.cycles.samples = max(24, int(sc.cycles.samples * 0.6))
    sc.render.filepath = str(SCRATCH_DIR / f"{out_name}-eyes.png")
    bpy.ops.render.render(write_still=True)
    meta_path = SCRATCH_DIR / "eyes.json"
    meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
    meta[out_name] = eyes
    meta_path.write_text(json.dumps(meta, indent=1))
    EYE_OBJS.clear()


JOBS = {
    "soot": lambda: build_soot("#1D202A", "#68728C", "soot", res=512, samples=54),
    "soot-berry": lambda: build_soot("#DE7D90", "#FFE2E8", "soot-berry", res=512, samples=46),
    "soot-cobalt": lambda: build_soot("#3C68CE", "#B0CAFF", "soot-cobalt", res=512, samples=46),
    "soot-matcha": lambda: build_soot("#698D67", "#CBE5C6", "soot-matcha", res=512, samples=46),
    "buddy": lambda: build_buddy("#969CE4", "#F4F6FF", "buddy", res=512, samples=46),
    "moss": lambda: build_buddy("#5D7556", "#C2D4BA", "moss", res=512, samples=46),
    "buddy-caramel": lambda: build_buddy("#CE8E5E", "#FFE8D4", "buddy-caramel", res=512, samples=46),
    "buddy-oat": lambda: build_buddy("#EDE3CE", "#FFFDF8", "buddy-oat", res=512, samples=46),
    "butter-cloud": lambda: build_cloud("#F5D37C", "#FFF9E4", "butter-cloud", res=512, samples=46),
    "cloud-sky": lambda: build_cloud("#82B3E4", "#EAF5FF", "cloud-sky", res=512, samples=46),
    "cloud-peach": lambda: build_cloud("#E68D78", "#FFE6DF", "cloud-peach", res=512, samples=46),
    "cloud-lilac": lambda: build_cloud("#BC9FD9", "#F6EEFF", "cloud-lilac", res=512, samples=46),
}

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
for name in (argv or list(JOBS)):
    print(f"=== rendering {name} ===", flush=True)
    JOBS[name]()
print("LAYERS DONE", flush=True)
