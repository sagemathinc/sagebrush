# Plotting: what the plot objects say about themselves (the picture itself
# is checked elsewhere).  Starter rows.

#@ plot2d plot-repr
plot(sin(x), (x, 0, 2*pi))
#@ plot2d plot-bounds
g = plot(x^2, (x, -1, 2))
(round(g.xmin(), 6), round(g.xmax(), 6))
#@ plot2d plot-ymin-ymax
g = plot(x^2, (x, -1, 2))
(round(g.ymin(), 3), round(g.ymax(), 3))
#@ plot2d plot-sum
g = plot(sin(x), (x, 0, 1)) + plot(cos(x), (x, 0, 1))
len(g)
#@ plot2d plot-list
len(plot([sin(x), cos(x), x], (x, 0, 1)))
#@ plot2d plot-options
g = plot(sin(x), (x, 0, 1), color='red', thickness=2)
g[0].options()['rgbcolor']
#@ plot2d plot-legend
g = plot(sin(x), (x, 0, 1), legend_label='sin')
g[0].options()['legend_label']
#@ plot2d plot-function-python
plot(lambda t: t^2, (0, 1))
#@ plot2d plot-poly
R.<t> = QQ[]
plot(t^3 - t, -2, 2)
#@ plot2d plot-axes-labels
g = plot(x, (x, 0, 1), axes_labels=['$x$', '$y$'])
g.axes_labels()
#@ plot2d plot-aspect
g = plot(x, (x, 0, 1))
g.set_aspect_ratio(1)
g.aspect_ratio()
#@ plot2d plot-bad-range
plot(sin(x), (x, 1))
#@ primitives point-repr
point((1, 2))
#@ primitives points-len
points([(0, 0), (1, 1), (2, 4)])
#@ primitives line
line([(0, 0), (1, 1), (2, 0)])
#@ primitives circle
circle((0, 0), 1)
#@ primitives polygon
polygon([(0, 0), (1, 0), (0, 1)])
#@ primitives text
text("hello", (1, 1))
#@ primitives arrow
arrow((0, 0), (1, 1))
#@ primitives disk
disk((0, 0), 1, (0, pi/2))
#@ primitives graphics-sum-count
g = point((0, 0)) + line([(0, 0), (1, 1)]) + circle((0, 0), 1)
len(g)
#@ primitives empty-graphics
Graphics()
#@ curves parametric-plot
parametric_plot((cos(x), sin(x)), (x, 0, 2*pi))
#@ curves polar-plot
polar_plot(1 + cos(x), (x, 0, 2*pi))
#@ curves implicit-plot
var('y')
implicit_plot(x^2 + y^2 == 1, (x, -2, 2), (y, -2, 2))
#@ curves contour-plot
var('y')
contour_plot(x*y, (x, -1, 1), (y, -1, 1))
#@ curves density-plot
var('y')
density_plot(x*y, (x, -1, 1), (y, -1, 1))
#@ curves list-plot
list_plot([1, 4, 9, 16])
#@ curves list-plot-pairs
list_plot([(0, 1), (1, 3)], plotjoined=True)
#@ curves bar-chart
bar_chart([1, 3, 2])
#@ curves region-plot
var('y')
region_plot(x^2 + y^2 < 1, (x, -1, 1), (y, -1, 1))
#@ curves vector-field
var('y')
plot_vector_field((-y, x), (x, -1, 1), (y, -1, 1))
#@ plot3d plot3d-repr
var('y')
plot3d(x*y, (x, -1, 1), (y, -1, 1))
#@ plot3d parametric-plot3d
parametric_plot3d((cos(x), sin(x), x), (x, 0, 4*pi))
#@ plot3d sphere
sphere()
#@ plot3d point3d
point3d((1, 2, 3))
#@ arrays graphics-array
graphics_array([plot(sin(x), (x, 0, 1)), plot(cos(x), (x, 0, 1))])
#@ arrays graphics-array-shape
graphics_array([[plot(x, (x, 0, 1))] * 2] * 2).nrows()
#@ objects ellcurve-plot
EllipticCurve([0, 0, 1, -1, 0]).plot()
#@ objects matrix-plot
matrix_plot(matrix([[1, 0], [0, 1]]))
#@ objects complex-plot
complex_plot(x^2, (-1, 1), (-1, 1))
