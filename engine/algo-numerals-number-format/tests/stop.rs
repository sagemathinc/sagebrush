//! A stop request ends the loops over cells with an error value (alone in this file: the request is global).
use tb_number_format::*;

#[test]
fn stops() {
    let cells = vec![Some(1.5); 1000];
    let o = ColumnOptions::r_style();
    let read = || parse_column(&["1"], &[Style::plain()], &[], &ParseOptions::default());
    sagebrush_interrupt::request();
    assert_eq!(format_column(&cells, &o), Err(Error::Interrupted));
    assert_eq!(format_complex_column(&cells, &cells, "i", &o), Err(Error::Interrupted));
    assert_eq!(format_matrix(&cells, &MatrixOptions::matlab_short()), Err(Error::Interrupted));
    assert_eq!(read(), Err(Error::Interrupted));
    sagebrush_interrupt::clear();
    assert!(format_column(&cells, &o).is_ok() && read().is_ok());
    // Another host's question: asked again and again, so a stop in the middle ends the call.
    thread_local!(static ASKED: std::cell::Cell<u32> = const { std::cell::Cell::new(0) });
    let third = || ASKED.replace(ASKED.get() + 1) == 2;
    assert_eq!(with_stop(third, || format_column(&cells, &o)), Err(Error::Interrupted));
    assert_eq!((ASKED.get(), format_column(&cells, &o).is_ok(), ASKED.get()), (3, true, 3));
}
