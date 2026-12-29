"""blender -b -P view.py -- <in.glb> <out.png> [light.exr]: photographs a finished GLB from four sides."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
a = sys.argv[sys.argv.index('--') + 1:]
reset()
bpy.ops.import_scene.gltf(filepath=a[0])
photograph(a[1], (0, 35, -50, 180), 640, samples=32, light=a[2] if len(a) > 2 else 'studio.exr', distance=5.6)
