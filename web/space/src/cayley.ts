// The one math program that may run on open. Build the same expression at its first grid.
const variables = "x, y, z = var('x y z')";
const surface = (grid = "") => `implicit_plot3d(x^2 + y^2 + z^2 + 2*x*y*z - 1 == 0,
    (x,-2,2), (y,-2,2), (z,-2,2), ${grid}color='teal')`;

export const cayley = variables + "\n" + surface();
export const preview = `import json
${variables}
print(json.dumps(${surface("plot_points=10, ")}._scene()))`;
