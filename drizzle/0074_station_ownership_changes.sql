-- Append-only ownership events. No station, transaction or balance is rewritten.
CREATE TABLE IF NOT EXISTS `station_ownership_changes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `station_id` int NOT NULL,
  `previous_owner_id` int NOT NULL,
  `new_owner_id` int NOT NULL,
  `changed_by` int NOT NULL,
  `previous_owner_name` varchar(255) DEFAULT NULL,
  `new_owner_name` varchar(255) DEFAULT NULL,
  `changed_by_name` varchar(255) DEFAULT NULL,
  `reason` varchar(500) NOT NULL,
  `request_id` varchar(36) NOT NULL,
  `effective_at` datetime(3) NOT NULL,
  `transaction_id_cutoff` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_station_ownership_request` (`request_id`),
  KEY `idx_station_ownership_cutoff` (`station_id`, `transaction_id_cutoff`, `id`),
  KEY `idx_station_ownership_previous` (`previous_owner_id`, `station_id`),
  KEY `idx_station_ownership_new` (`new_owner_id`, `station_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
