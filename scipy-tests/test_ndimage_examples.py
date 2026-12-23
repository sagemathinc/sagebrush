# Numerical examples from SciPy 1.18.1 ndimage docstrings.
import sys
sys.tracebacklimit = 0
import numpy as np
from scipy import ndimage

# correlate1d
from scipy.ndimage import correlate1d
print(repr(correlate1d([2, 8, 0, 4, 1, 9, 9, 0], weights=[1, 3])))

# convolve1d
from scipy.ndimage import convolve1d
print(repr(convolve1d([2, 8, 0, 4, 1, 9, 9, 0], weights=[1, 3])))

# gaussian_filter1d
from scipy.ndimage import gaussian_filter1d
import numpy as np
print(repr(gaussian_filter1d([1.0, 2.0, 3.0, 4.0, 5.0], 1)))
print(repr(gaussian_filter1d([1.0, 2.0, 3.0, 4.0, 5.0], 4)))

# gaussian_filter
from scipy.ndimage import gaussian_filter
import numpy as np
a = np.arange(50, step=2).reshape((5,5))
print(repr(a))
print(repr(gaussian_filter(a, sigma=1)))

# correlate
from scipy.ndimage import correlate
import numpy as np
input_img = np.arange(25).reshape(5,5)
print(input_img)
weights = [[0, 1, 0],
           [1, 1, 1],
           [0, 1, 0]]
print(repr(correlate(input_img, weights)))

# convolve
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
k = np.array([[1,1,1],[1,1,0],[1,0,0]])
from scipy import ndimage
print(repr(ndimage.convolve(a, k, mode='constant', cval=0.0)))
print(repr(ndimage.convolve(a, k, mode='constant', cval=1.0)))
b = np.array([[2, 0, 0],
              [1, 0, 0],
              [0, 0, 0]])
k = np.array([[0,1,0], [0,1,0], [0,1,0]])
print(repr(ndimage.convolve(b, k, mode='reflect')))
k = np.array([[1,0,0],[0,1,0],[0,0,1]])
print(repr(ndimage.convolve(b, k)))
c = np.array([[2, 0, 1],
              [1, 0, 0],
              [0, 0, 0]])
k = np.array([[0, 1, 0],
              [0, 1, 0],
              [0, 1, 0],
              [0, 1, 0],
              [0, 1, 0]])
print(repr(ndimage.convolve(c, k, mode='nearest')))

# uniform_filter1d
from scipy.ndimage import uniform_filter1d
print(repr(uniform_filter1d([2, 8, 0, 4, 1, 9, 9, 0], size=3)))

# minimum_filter1d
from scipy.ndimage import minimum_filter1d
print(repr(minimum_filter1d([2, 8, 0, 4, 1, 9, 9, 0], size=3)))

# maximum_filter1d
from scipy.ndimage import maximum_filter1d
print(repr(maximum_filter1d([2, 8, 0, 4, 1, 9, 9, 0], size=3)))

# geometric_transform
import numpy as np
from scipy.ndimage import geometric_transform
a = np.arange(12.).reshape((4, 3))
def shift_func(output_coords):
    return (output_coords[0] - 0.5, output_coords[1] - 0.5)
print(repr(geometric_transform(a, shift_func)))
b = [1, 2, 3, 4, 5]
def shift_func(output_coords):
    return (output_coords[0] - 3,)
print(repr(geometric_transform(b, shift_func, mode='constant')))
print(repr(geometric_transform(b, shift_func, mode='nearest')))
print(repr(geometric_transform(b, shift_func, mode='reflect')))
print(repr(geometric_transform(b, shift_func, mode='wrap')))

# map_coordinates
from scipy import ndimage
import numpy as np
a = np.arange(12.).reshape((4, 3))
print(repr(a))
print(repr(ndimage.map_coordinates(a, [[0.5, 2], [0.5, 1]], order=1)))
inds = np.array([[0.5, 2], [0.5, 4]])
print(repr(ndimage.map_coordinates(a, inds, order=1, cval=-33.3)))
print(repr(ndimage.map_coordinates(a, inds, order=1, mode='nearest')))
print(repr(ndimage.map_coordinates(a, inds, order=1, cval=0, output=bool)))

# label
from scipy.ndimage import label, generate_binary_structure
import numpy as np
a = np.array([[0,0,1,1,0,0],
              [0,0,0,1,0,0],
              [1,1,0,0,1,0],
              [0,0,0,1,0,0]])
labeled_array, num_features = label(a)
print(repr(num_features))
print(repr(labeled_array))
s = generate_binary_structure(2,2)
s = [[1,1,1],
     [1,1,1],
     [1,1,1]]
labeled_array, num_features = label(a, structure=s)
print(repr(num_features))
print(repr(labeled_array))

# find_objects
from scipy import ndimage
import numpy as np
a = np.zeros((6,6), dtype=int)
a[2:4, 2:4] = 1
a[4, 4] = 1
a[:2, :3] = 2
a[0, 5] = 3
print(repr(a))
print(repr(ndimage.find_objects(a)))
print(repr(ndimage.find_objects(a, max_label=2)))
print(repr(ndimage.find_objects(a == 1, max_label=2)))
loc = ndimage.find_objects(a)[0]
print(repr(a[loc]))

# labeled_comprehension
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
from scipy import ndimage
lbl, nlbl = ndimage.label(a)
lbls = np.arange(1, nlbl+1)
print(repr(ndimage.labeled_comprehension(a, lbl, lbls, np.mean, float, 0)))
lbls = np.arange(1, nlbl+2)
print(repr(ndimage.labeled_comprehension(a, lbl, lbls, np.mean, float, -1)))
def fn(val, pos):
    print("fn says: %s : %s" % (val, pos))
    return (val.sum()) if (pos.sum() % 2 == 0) else (-val.sum())
print(repr(ndimage.labeled_comprehension(a, lbl, lbls, fn, float, 0, True)))

# sum_labels
from scipy import ndimage
input =  [0,1,2,3]
labels = [1,1,2,2]
print(repr(ndimage.sum_labels(input, labels, index=[1,2])))
print(repr(ndimage.sum_labels(input, labels, index=1)))
print(repr(ndimage.sum_labels(input, labels)))

# mean
from scipy import ndimage
import numpy as np
a = np.arange(25).reshape((5,5))
labels = np.zeros_like(a)
labels[3:5,3:5] = 1
index = np.unique(labels)
print(repr(labels))
print(repr(index))
print(repr(ndimage.mean(a, labels=labels, index=index)))

# variance
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
from scipy import ndimage
print(repr(ndimage.variance(a)))
lbl, nlbl = ndimage.label(a)
print(repr(ndimage.variance(a, lbl, index=np.arange(1, nlbl+1))))
print(repr(ndimage.variance(a, lbl)))

# standard_deviation
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
from scipy import ndimage
print(repr(ndimage.standard_deviation(a)))
lbl, nlbl = ndimage.label(a)
print(repr(ndimage.standard_deviation(a, lbl, index=np.arange(1, nlbl+1))))
print(repr(ndimage.standard_deviation(a, lbl)))

# minimum
from scipy import ndimage
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
labels, labels_nb = ndimage.label(a)
print(repr(labels))
print(repr(ndimage.minimum(a, labels=labels, index=np.arange(1, labels_nb + 1))))
print(repr(ndimage.minimum(a)))
print(repr(ndimage.minimum(a, labels=labels)))

# maximum
import numpy as np
a = np.arange(16).reshape((4,4))
print(repr(a))
labels = np.zeros_like(a)
labels[:2,:2] = 1
labels[2:, 1:3] = 2
print(repr(labels))
from scipy import ndimage
print(repr(ndimage.maximum(a)))
print(repr(ndimage.maximum(a, labels=labels, index=[1,2])))
print(repr(ndimage.maximum(a, labels=labels)))
b = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
labels, labels_nb = ndimage.label(b)
print(repr(labels))
print(repr(ndimage.maximum(b, labels=labels, index=np.arange(1, labels_nb + 1))))

# minimum_position
import numpy as np
a = np.array([[10, 20, 30],
              [40, 80, 100],
              [1, 100, 200]])
b = np.array([[1, 2, 0, 1],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
from scipy import ndimage
print(repr(ndimage.minimum_position(a)))
print(repr(ndimage.minimum_position(b)))
label, pos = ndimage.label(a)
print(repr(ndimage.minimum_position(a, label, index=np.arange(1, pos+1))))
label, pos = ndimage.label(b)
print(repr(ndimage.minimum_position(b, label, index=np.arange(1, pos+1))))

# maximum_position
from scipy import ndimage
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
print(repr(ndimage.maximum_position(a)))
lbl = np.array([[0, 1, 2, 3],
                [0, 1, 2, 3],
                [0, 1, 2, 3],
                [0, 1, 2, 3]])
print(repr(ndimage.maximum_position(a, lbl, 1)))
print(repr(ndimage.maximum_position(a, lbl)))
print(repr(ndimage.maximum_position(a, lbl, 2)))

# extrema
import numpy as np
a = np.array([[1, 2, 0, 0],
              [5, 3, 0, 4],
              [0, 0, 0, 7],
              [9, 3, 0, 0]])
from scipy import ndimage
print(repr(ndimage.extrema(a)))
lbl, nlbl = ndimage.label(a)
print(repr(ndimage.extrema(a, lbl, index=np.arange(1, nlbl+1))))
print(repr(ndimage.extrema(a, lbl)))

# center_of_mass
import numpy as np
a = np.array(([0,0,0,0],
              [0,1,1,0],
              [0,1,1,0],
              [0,1,1,0]))
from scipy import ndimage
print(repr(ndimage.center_of_mass(a)))
b = np.array(([0,1,1,0],
              [0,1,0,0],
              [0,0,0,0],
              [0,0,1,1],
              [0,0,1,1]))
lbl = ndimage.label(b)[0]
print(repr(ndimage.center_of_mass(b, lbl, [1,2])))
c = np.array(([-1,0,0,0],
              [0,-1,-1,0],
              [0,1,-1,0],
              [0,1,1,0]))
print(repr(ndimage.center_of_mass(c)))
d = np.array([-1, 1])
print(repr(ndimage.center_of_mass(d)))

# histogram
import numpy as np
a = np.array([[ 0.    ,  0.2146,  0.5962,  0.    ],
              [ 0.    ,  0.7778,  0.    ,  0.    ],
              [ 0.    ,  0.    ,  0.    ,  0.    ],
              [ 0.    ,  0.    ,  0.7181,  0.2787],
              [ 0.    ,  0.    ,  0.6573,  0.3094]])
from scipy import ndimage
print(repr(ndimage.histogram(a, 0, 1, 10)))
lbl, nlbl = ndimage.label(a)
print(repr(ndimage.histogram(a, 0, 1, 10, lbl)))
print(repr(ndimage.histogram(a, 0, 1, 10, lbl, 2)))

# iterate_structure
from scipy import ndimage
struct = ndimage.generate_binary_structure(2, 1)
print(repr(struct.astype(int)))
print(repr(ndimage.iterate_structure(struct, 2).astype(int)))
print(repr(ndimage.iterate_structure(struct, 3).astype(int)))

# generate_binary_structure
from scipy import ndimage
import numpy as np
struct = ndimage.generate_binary_structure(2, 1)
print(repr(struct))
a = np.zeros((5,5))
a[2, 2] = 1
print(repr(a))
b = ndimage.binary_dilation(a, structure=struct).astype(a.dtype)
print(repr(b))
print(repr(ndimage.binary_dilation(b, structure=struct).astype(a.dtype)))
struct = ndimage.generate_binary_structure(2, 2)
print(repr(struct))
struct = ndimage.generate_binary_structure(3, 1)
print(repr(struct))

# binary_erosion
from scipy import ndimage
import numpy as np
a = np.zeros((7,7), dtype=int)
a[1:6, 2:5] = 1
print(repr(a))
print(repr(ndimage.binary_erosion(a).astype(a.dtype)))
print(repr(ndimage.binary_erosion(a, structure=np.ones((5,5))).astype(a.dtype)))

# binary_dilation
from scipy import ndimage
import numpy as np
a = np.zeros((5, 5))
a[2, 2] = 1
print(repr(a))
print(repr(ndimage.binary_dilation(a)))
print(repr(ndimage.binary_dilation(a).astype(a.dtype)))
struct1 = ndimage.generate_binary_structure(2, 1)
print(repr(struct1))
struct2 = ndimage.generate_binary_structure(2, 2)
print(repr(struct2))
print(repr(ndimage.binary_dilation(a, structure=struct1).astype(a.dtype)))
print(repr(ndimage.binary_dilation(a, structure=struct2).astype(a.dtype)))
print(repr(ndimage.binary_dilation(a, structure=struct1,\
iterations=2).astype(a.dtype)))

# binary_opening
from scipy import ndimage
import numpy as np
a = np.zeros((5,5), dtype=int)
a[1:4, 1:4] = 1
a[4, 4] = 1
print(repr(a))
print(repr(ndimage.binary_opening(a, structure=np.ones((3,3))).astype(int)))
print(repr(ndimage.binary_opening(a).astype(int)))
print(repr(ndimage.binary_erosion(a).astype(int)))
print(repr(ndimage.binary_dilation(ndimage.binary_erosion(a)).astype(int)))

# binary_closing
from scipy import ndimage
import numpy as np
a = np.zeros((5,5), dtype=int)
a[1:-1, 1:-1] = 1
a[2,2] = 0
print(repr(a))
print(repr(ndimage.binary_closing(a).astype(int)))
print(repr(ndimage.binary_dilation(a).astype(int)))
print(repr(ndimage.binary_erosion(ndimage.binary_dilation(a)).astype(int)))
a = np.zeros((7,7), dtype=int)
a[1:6, 2:5] = 1
a[1:3,3] = 0
print(repr(a))
print(repr(ndimage.binary_closing(a).astype(int)))
print(repr(ndimage.binary_closing(a, structure=np.ones((2,2))).astype(int)))

# binary_hit_or_miss
from scipy import ndimage
import numpy as np
a = np.zeros((7,7), dtype=int)
a[1, 1] = 1
a[2:4, 2:4] = 1
a[4:6, 4:6] = 1
print(repr(a))
structure1 = np.array([[1, 0, 0], [0, 1, 1], [0, 1, 1]])
print(repr(structure1))
print(repr(ndimage.binary_hit_or_miss(a, structure1=structure1).astype(int)))
print(repr(ndimage.binary_hit_or_miss(a, structure1=structure1,\
origin1=1).astype(int)))

# binary_propagation
from scipy import ndimage
import numpy as np
input = np.zeros((8, 8), dtype=int)
input[2, 2] = 1
mask = np.zeros((8, 8), dtype=int)
mask[1:4, 1:4] = mask[4, 4]  = mask[6:8, 6:8] = 1
print(repr(input))
print(repr(mask))
print(repr(ndimage.binary_propagation(input, mask=mask).astype(int)))
print(repr(ndimage.binary_propagation(input, mask=mask,\
structure=np.ones((3,3))).astype(int)))
a = np.zeros((6,6), dtype=int)
a[2:5, 2:5] = 1
a[0, 0] = 1
a[5, 5] = 1
print(repr(a))
print(repr(ndimage.binary_opening(a).astype(int)))
b = ndimage.binary_erosion(a)
print(repr(b.astype(int)))
print(repr(ndimage.binary_propagation(b, mask=a).astype(int)))

# binary_fill_holes
from scipy import ndimage
import numpy as np
a = np.zeros((5, 5), dtype=int)
a[1:4, 1:4] = 1
a[2,2] = 0
print(repr(a))
print(repr(ndimage.binary_fill_holes(a).astype(int)))
print(repr(ndimage.binary_fill_holes(a, structure=np.ones((5,5))).astype(int)))

# grey_erosion
from scipy import ndimage
import numpy as np
a = np.zeros((7,7), dtype=int)
a[1:6, 1:6] = 3
a[4,4] = 2
a[2,3] = 1
print(repr(a))
print(repr(ndimage.grey_erosion(a, size=(3,3))))
footprint = ndimage.generate_binary_structure(2, 1)
print(repr(footprint))
print(repr(ndimage.grey_erosion(a, footprint=footprint)))

# grey_dilation
from scipy import ndimage
import numpy as np
a = np.zeros((7,7), dtype=int)
a[2:5, 2:5] = 1
a[4,4] = 2
a[2,3] = 3
print(repr(a))
print(repr(ndimage.grey_dilation(a, size=(3,3))))
print(repr(ndimage.grey_dilation(a, footprint=np.ones((3,3)))))
s = ndimage.generate_binary_structure(2,1)
print(repr(s))
print(repr(ndimage.grey_dilation(a, footprint=s)))
print(repr(ndimage.grey_dilation(a, size=(3,3), structure=np.ones((3,3)))))

# grey_opening
from scipy import ndimage
import numpy as np
a = np.arange(36).reshape((6,6))
a[3, 3] = 50
print(repr(a))
print(repr(ndimage.grey_opening(a, size=(3,3))))

# grey_closing
from scipy import ndimage
import numpy as np
a = np.arange(36).reshape((6,6))
a[3,3] = 0
print(repr(a))
print(repr(ndimage.grey_closing(a, size=(3,3))))

# morphological_gradient
from scipy import ndimage
import numpy as np
a = np.zeros((7,7), dtype=int)
a[2:5, 2:5] = 1
print(repr(ndimage.morphological_gradient(a, size=(3,3))))
print(repr(ndimage.grey_dilation(a, size=(3,3)) -\
 ndimage.grey_erosion(a, size=(3,3))))
a = np.zeros((7,7), dtype=int)
a[2:5, 2:5] = 1
a[4,4] = 2
a[2,3] = 3
print(repr(a))
print(repr(ndimage.morphological_gradient(a, size=(3,3))))

# white_tophat
from scipy.ndimage import generate_binary_structure, white_tophat
import numpy as np
square = generate_binary_structure(rank=2, connectivity=3)
bright_on_gray = np.array([[2, 3, 3, 3, 2],
                           [3, 4, 5, 4, 3],
                           [3, 5, 9, 5, 3],
                           [3, 4, 5, 4, 3],
                           [2, 3, 3, 3, 2]])
print(repr(white_tophat(input=bright_on_gray, structure=square)))

# black_tophat
from scipy.ndimage import generate_binary_structure, black_tophat
import numpy as np
square = generate_binary_structure(rank=2, connectivity=3)
dark_on_gray = np.array([[7, 6, 6, 6, 7],
                         [6, 5, 4, 5, 6],
                         [6, 4, 0, 4, 6],
                         [6, 5, 4, 5, 6],
                         [7, 6, 6, 6, 7]])
print(repr(black_tophat(input=dark_on_gray, structure=square)))

# distance_transform_edt
from scipy import ndimage
import numpy as np
a = np.array(([0,1,1,1,1],
              [0,0,1,1,1],
              [0,1,1,1,1],
              [0,1,1,1,0],
              [0,1,1,0,0]))
print(repr(ndimage.distance_transform_edt(a)))
print(repr(ndimage.distance_transform_edt(a, sampling=[2,1])))
edt, inds = ndimage.distance_transform_edt(a, return_indices=True)
print(repr(inds))
indices = np.zeros(((np.ndim(a),) + a.shape), dtype=np.int32)
print(repr(ndimage.distance_transform_edt(a, return_indices=True, indices=indices)))
print(repr(indices))

# Numeric parts of plotting examples. Use a small deterministic image
# in place of scipy.datasets downloads and a seeded random walk.
rng = np.random.default_rng(129)
x = rng.standard_normal(101).cumsum()
for sigma in (3, 6):
    print(repr(ndimage.gaussian_filter1d(x, sigma)[::10]))

ascent = np.arange(36).reshape((6, 6))
print(repr(ndimage.gaussian_filter(ascent, sigma=5)))
for edge in (ndimage.prewitt, ndimage.sobel):
    image = ascent.astype(np.int32)
    h, v = edge(image, 0), edge(image, 1)
    magnitude = np.sqrt(h ** 2 + v ** 2)
    magnitude *= 255.0 / np.max(magnitude)
    print(repr(magnitude))
print(repr(ndimage.laplace(ascent)))
for sigma in (1, 3):
    print(repr(ndimage.gaussian_laplace(ascent, sigma=sigma)))
print(repr(ndimage.gaussian_gradient_magnitude(ascent, sigma=5)))
for f in (ndimage.uniform_filter, ndimage.minimum_filter, ndimage.maximum_filter, ndimage.median_filter):
    print(repr(f(ascent, size=20)))
print(repr(ndimage.rank_filter(ascent, rank=42, size=20)))
print(repr(ndimage.percentile_filter(ascent, percentile=20, size=20)))


def local_range(input_line, output_line):
    # Equivalent to sliding_window_view(input_line, 3) in the example.
    v = np.stack([input_line[:-2], input_line[1:-1], input_line[2:]], axis=1)
    output_line[:] = v.max(axis=1) - v.min(axis=1)


print(repr(ndimage.generic_filter1d(np.arange(1., 6.), local_range, filter_size=3)))
small = ndimage.zoom(ascent, 0.5)
print(repr(ndimage.generic_filter(small, np.amax, [5, 5])))
print(repr(ndimage.generic_filter(small, lambda v: np.amax(v) - np.amin(v), [5, 5])))
orig_img = np.eye(20)
orig_img[10, :] = 1.0
for axis in (0, 1):
    print(repr(ndimage.spline_filter1d(orig_img, axis=axis)[::5, ::5]))
print(repr(ndimage.spline_filter(orig_img, order=3)[::5, ::5]))
print(repr(ndimage.affine_transform(ascent, (0.5, 2))))
matrix = ((0, 1), (1, 0))
print(repr(ndimage.affine_transform(ascent, matrix, output_shape=(8, 8))))
print(repr(ndimage.affine_transform(ascent, matrix, offset=(-1, -1), output_shape=(8, 8))))
print(repr(ndimage.shift(ascent, (2, 0))))
print(repr(ndimage.shift(ascent, (-2, 1))))
print(repr(ndimage.zoom(ascent, 3.0)[::3, ::3]))
for reshape in (False, True):
    print(repr(ndimage.rotate(ascent, 45, reshape=reshape)))
spectrum = np.fft.fft2(ascent)
for f, size in ((ndimage.fourier_gaussian, 4), (ndimage.fourier_uniform, 20),
                (ndimage.fourier_ellipsoid, 20), (ndimage.fourier_shift, 200)):
    print(repr(np.fft.ifft2(f(spectrum, size)).real))


def add_circle(center_x, center_y, radius, image):
    xx, yy = np.mgrid[:image.shape[0], :image.shape[1]]
    circle = (xx - center_x) ** 2 + (yy - center_y) ** 2
    image[np.sqrt(circle) < radius] = 1


image = np.zeros((100, 100), dtype=np.uint8)
image[35:65, 20:80] = 1
for center_x, center_y, radius in [(28, 65, 10), (37, 30, 10), (70, 45, 20), (45, 80, 10)]:
    add_circle(center_x, center_y, radius, image)
for metric in ("euclidean", "taxicab", "chessboard"):
    dist = ndimage.distance_transform_bf(image, metric=metric)
    print(dist.dtype, dist.max(), repr(dist[::20, ::20]))
    if metric != "euclidean":
        print(np.array_equal(dist, ndimage.distance_transform_cdt(image, metric=metric)))
