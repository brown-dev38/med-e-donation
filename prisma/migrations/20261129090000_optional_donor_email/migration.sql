-- Donors may leave email empty; staff then hand over or download the certificate PDF.
ALTER TABLE `donations` MODIFY `email` VARCHAR(255) NULL;
