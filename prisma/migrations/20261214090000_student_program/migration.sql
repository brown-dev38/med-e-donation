-- Curriculum of each scholarship student (optional; existing rows stay empty until edited).
ALTER TABLE `scholarship_students` ADD COLUMN `program` VARCHAR(255) NULL AFTER `year_level`;
