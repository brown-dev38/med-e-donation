-- Look of the acknowledgement certificate. The defaults are the design used so far.
ALTER TABLE `certificate_settings`
  ADD COLUMN `primary_color` CHAR(7) NOT NULL DEFAULT '#204d3c',
  ADD COLUMN `accent_color` CHAR(7) NOT NULL DEFAULT '#b08d4a',
  ADD COLUMN `text_color` CHAR(7) NOT NULL DEFAULT '#243e34',
  ADD COLUMN `paper_color` CHAR(7) NOT NULL DEFAULT '#fffdf8',
  ADD COLUMN `frame_style` VARCHAR(10) NOT NULL DEFAULT 'double',
  ADD COLUMN `show_logo` BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN `background_image_path` VARCHAR(500) NULL,
  ADD COLUMN `background_opacity` TINYINT UNSIGNED NOT NULL DEFAULT 100;
