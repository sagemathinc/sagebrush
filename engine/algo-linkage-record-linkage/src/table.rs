use crate::Error;

/// A day of the proleptic Gregorian calendar.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Date {
    year: u16,
    month: u8,
    day: u8,
}

/// Number of days of a month; 0 if there is no such month.
fn last_day(year: u16, month: u8) -> u8 {
    let leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => 28 + leap as u8,
        _ => 0,
    }
}

impl Date {
    /// `None` if there is no such day (years 1 to 9999).
    pub fn new(year: u16, month: u8, day: u8) -> Option<Date> {
        ((1..=9999).contains(&year) && (1..=last_day(year, month)).contains(&day)).then_some(Date { year, month, day })
    }
    pub fn year(&self) -> u16 {
        self.year
    }
    pub fn month(&self) -> u8 {
        self.month
    }
    pub fn day(&self) -> u8 {
        self.day
    }
    /// Days since 0001-01-01.
    pub fn day_number(&self) -> i32 {
        let y = self.year as i32 - 1; // whole years before
        let months: i32 = (1..self.month).map(|m| last_day(self.year, m) as i32).sum();
        365 * y + y / 4 - y / 100 + y / 400 + months + self.day as i32 - 1
    }
    /// Same year, day and month exchanged.
    pub fn is_swap_of(&self, o: &Date) -> bool {
        self.year == o.year && self.month == o.day && self.day == o.month
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Column {
    Text(Vec<Option<String>>),
    Number(Vec<Option<f64>>),
    Date(Vec<Option<Date>>),
}

impl Column {
    pub fn len(&self) -> usize {
        match self {
            Column::Text(v) => v.len(),
            Column::Number(v) => v.len(),
            Column::Date(v) => v.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    pub(crate) fn same_kind(&self, o: &Column) -> bool {
        std::mem::discriminant(self) == std::mem::discriminant(o)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Table {
    columns: Vec<Column>,
    rows: usize,
}

impl Table {
    pub fn new(columns: Vec<Column>) -> Result<Table, Error> {
        let rows = columns.first().map_or(0, |c| c.len());
        if columns.iter().any(|c| c.len() != rows) {
            return Err(Error::Shape("columns of different length"));
        }
        // row numbers are u32, and the largest stands for none
        if rows >= u32::MAX as usize {
            return Err(Error::TooLarge("records"));
        }
        Ok(Table { columns, rows })
    }
    pub fn rows(&self) -> usize {
        self.rows
    }
    pub fn columns(&self) -> &[Column] {
        &self.columns
    }
    pub(crate) fn column(&self, k: usize) -> Result<&Column, Error> {
        self.columns.get(k).ok_or(Error::Shape("no such column"))
    }
}
