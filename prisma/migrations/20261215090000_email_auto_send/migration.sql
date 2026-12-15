-- How donor emails are sent: FALSE = staff copy and send by hand, TRUE = the server sends through SMTP.
ALTER TABLE `certificate_settings` ADD COLUMN `email_auto_send` BOOLEAN NOT NULL DEFAULT FALSE AFTER `rd_email_body`;
