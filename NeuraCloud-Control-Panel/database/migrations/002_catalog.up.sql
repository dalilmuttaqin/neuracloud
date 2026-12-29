CREATE TABLE IF NOT EXISTS software (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  uuid CHAR(36) NOT NULL,
  slug VARCHAR(32) NOT NULL,
  name VARCHAR(64) NOT NULL,
  description VARCHAR(255) NOT NULL DEFAULT '',
  install_image VARCHAR(191) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  synced_at DATETIME NULL,
  sync_error VARCHAR(255) NULL,
  UNIQUE KEY uq_software_slug (slug),
  UNIQUE KEY uq_software_uuid (uuid)
);
CREATE TABLE IF NOT EXISTS software_versions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  software_id INT UNSIGNED NOT NULL,
  version VARCHAR(32) NOT NULL,
  java_version SMALLINT UNSIGNED NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_key VARCHAR(40) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sv (software_id, version),
  KEY ix_sv_sort (software_id, is_active, sort_key),
  CONSTRAINT fk_sv_software FOREIGN KEY (software_id) REFERENCES software(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS products (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(64) NOT NULL,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  price BIGINT UNSIGNED NOT NULL,
  duration_days INT UNSIGNED NOT NULL DEFAULT 30,
  stock INT UNSIGNED NULL COMMENT 'NULL = tidak dibatasi, selain itu jumlah server aktif maksimal',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  deleted_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_products_slug (slug),
  KEY ix_products_active (is_active, sort_order)
);
CREATE TABLE IF NOT EXISTS product_limits (
  product_id INT UNSIGNED PRIMARY KEY,
  memory_mb INT UNSIGNED NOT NULL,
  cpu_percent INT UNSIGNED NOT NULL,
  disk_mb INT UNSIGNED NOT NULL,
  backup_limit INT UNSIGNED NOT NULL DEFAULT 0,
  database_limit INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT fk_limits_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
);
