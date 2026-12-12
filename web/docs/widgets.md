<!-- description: Interactive widgets (ipywidgets) in a Sagebrush notebook: which ones there are, how they work with the reactive notebook, and where they differ from Jupyter's. -->
# Widgets

A notebook in Python mode can show ipywidgets: sliders, dropdowns, text boxes, buttons, progress bars, date pickers, file uploads and the rest. `import ipywidgets as widgets` works as in Jupyter; `@interact` and `interact(...)` too. Sagebrush draws each widget itself, in the page, rather than running ipywidgets' own JavaScript, so the controls look like the rest of Sagebrush and need no extension installed.

Most code written for Jupyter runs unchanged. This page lists where it behaves differently, and why.

## Why they're smooth here {#smooth}

Your code runs in this browser, in the same page as the controls. Moving a slider runs your function at once, with no trip to a server and back, so when the function is quick, as it usually is, its output follows the slider while you drag it. A slow function never falls behind: while it runs, Sagebrush keeps only the controls' latest values and runs those next, skipping the ones in between. A slider's ▶ steps through its values this way too, at up to 30 a second.

A notebook connected to a kernel on another computer (**Connect**) works the same way, but each run makes a round trip over the network to that computer, so it is as smooth as the connection allows.

## Where they come from {#history}

Mathematica's Manipulate showed how good this can feel: its kernel runs in the same program as the controls, so a slider and the picture it drives move together. William Stein wrote the Sage notebook's `@interact` after Manipulate, at Jason Grout's prompting, and Jason Grout's Jupyter widgets grew from Sage's `@interact`. A Jupyter notebook runs its kernel on a server, so each move of a control waits on a round trip. Sagebrush brings the code back next to the controls, as Manipulate has it, and keeps the ipywidgets you already know.

## Which widgets there are {#list}

- **Numbers:** IntSlider, FloatSlider, FloatLogSlider, IntRangeSlider, FloatRangeSlider, IntProgress, FloatProgress, IntText, FloatText, BoundedIntText, BoundedFloatText, Play.
- **Choices:** Dropdown, RadioButtons, ToggleButtons, Select, SelectionSlider, SelectionRangeSlider, SelectMultiple, Checkbox, ToggleButton, Valid.
- **Text:** Text, Textarea, Password, Combobox, Label, HTML, HTMLMath, TagsInput, ColorsInput, IntsInput, FloatsInput.
- **Other:** Button, ColorPicker, DatePicker, TimePicker, DatetimePicker, NaiveDatetimePicker, FileUpload, Image, Video, Audio, Output, VBox, HBox, Box, `interact`, `interactive`, `interactive_output`, `fixed`.

Widgets from other packages (ipyleaflet, bqplot, ipyvolume, anywidget and the like) aren't drawn: they need ipywidgets' JavaScript, which Sagebrush doesn't run. Controller (a game controller) isn't available.

## Widgets in a reactive notebook {#reactive}

A Sagebrush notebook is reactive: what it shows is what **Run all** would show. When a cell changes, the cells that use its names run again; a later cell may define a name again, and the cells below it then see the newer definition, as they would after Run all. Widgets are part of that.

- **A widget is an input.** When you move a slider, the cells that read the variable holding it run again, so `n = IntSlider(5)` in one cell and `print(n.value ** 2)` in the next keeps the square up to date, without an `observe` or an `interact`. (In Jupyter the second cell keeps the value it printed until you run it again.) The cell that shows the widget doesn't run again, so the widget stays as you left it.
- **A cell that changes a widget made in another cell runs with that cell.** If one cell makes `n = IntSlider(5)` and a later cell sets `n.value = 3`, the reactive notebook treats the later cell as changing the first cell's object: running it runs the first cell again before it, so that the notebook's state is what its code says. That makes a new slider, and whatever you had set on the page is lost. To set a widget from code without that, set it in the cell that makes it (`IntSlider(3)`), or in a callback of that cell (`button.on_click`, `observe`), which runs without running any cell.
- **Callbacks run in place.** A button's `on_click`, an `observe` handler and an `interact` function run when the control changes, and what they print appears under the controls, as in Jupyter. They don't make any cell run, except through the first rule above.
- **To turn reactivity off** in this browser, open the notebook with `?reactive=0` at the end of its address (`?reactive` turns it back on). The notebook then runs cells only when you run them, as Jupyter does.

## Setting a widget from Python {#from-python}

Setting a widget's value, its bounds, its options or its description from Python redraws its control wherever it is shown, while the cell runs: a progress bar filled in a loop moves as the loop runs.

- A control is redrawn at most about 30 times a second; its last value is always drawn. A loop that sets a progress bar a million times shows it moving smoothly and finishes at the right value.
- One widget shown in several places stays the same everywhere: moving one view moves the others. Only its 16 most recent views are redrawn; an older view, if it's still on the page, keeps showing what it showed.
- When a handler changes a value you just set on the page (clips it, or picks another), the page shows the corrected value.

## Where values differ from Jupyter's {#differences}

The values, defaults, errors and observer events follow ipywidgets 8.1.8; the selection widgets (Dropdown, RadioButtons, ToggleButtons, Select, SelectionSlider) are checked against it program by program. The differences:

- **Password** hides what you type on the page, but the text is still a value of the notebook: like every control's value, it is part of the notebook's run record (its TimeTravel history) and goes wherever the history goes, sync included. Don't type a real password into a notebook.
- **FileUpload** reads the files in your browser and gives them to Python; nothing is uploaded to a server. The files chosen at one time can be at most 10 MB together.
- **Image, Video and Audio** take bytes (`value=` or `from_file`), in a format browsers show: PNG, JPEG, GIF, WebP, SVG or BMP; MP4, WebM or Ogg; MP3, WAV, Ogg or WebM. `from_url` isn't available: the page loads no media from other sites.
- **DatetimePicker** gives a time-zone-aware datetime in your browser's time zone, as ipywidgets does; NaiveDatetimePicker gives one without a time zone.
- **Play**'s ▶ and ↻ on the page don't set its `playing` and `repeat` in Python; its value does follow. Each value is run before the next is taken, so a slow cell plays slowly rather than skipping.
- **SelectMultiple and SelectionRangeSlider** follow ipywidgets for the common cases; some rarer ways of changing their options can select differently.
- **`SelectionRangeSlider(options=...)`** with no value starts at the first option, `(first, first)`; ipywidgets 8.1.8 reports an empty value there while its slider shows the first option.
- **Layout and most of `style`** are accepted and ignored, except a progress bar's `bar_color`: controls are laid out by Sagebrush, one per row, label on the left. HBox and GridBox are drawn as a column too.
- **`link`, `jslink` and `dlink`** aren't available yet.

## In Jupyter {#jupyter}

A notebook from Sagebrush opens in Jupyter as an ordinary notebook. Run in Jupyter with Sagebrush's kernel, widgets aren't drawn: the cell shows a line naming each control and its value instead, and the code keeps working with those values.
