-- DesignSpace schema for MySQL 8.
CREATE DATABASE IF NOT EXISTS interior_design
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE interior_design;


CREATE TABLE IF NOT EXISTS designers (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  name VARCHAR(100) NOT NULL, 
  specialty VARCHAR(120) NOT NULL, 
  bio TEXT NOT NULL, 
  image VARCHAR(1000) NOT NULL, 
  active BOOL NOT NULL, 
  PRIMARY KEY (id), 
  UNIQUE (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS designs (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  title VARCHAR(120) NOT NULL, 
  category VARCHAR(40) NOT NULL, 
  style VARCHAR(40) NOT NULL, 
  description TEXT NOT NULL, 
  image VARCHAR(1000) NOT NULL, 
  PRIMARY KEY (id), 
  UNIQUE (title)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS furniture (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  title VARCHAR(120) NOT NULL, 
  category VARCHAR(40) NOT NULL, 
  price INTEGER NOT NULL, 
  description TEXT NOT NULL, 
  image VARCHAR(1000) NOT NULL, 
  model VARCHAR(24) NOT NULL, 
  model_asset JSON NULL,
  PRIMARY KEY (id), 
  UNIQUE (title)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  name VARCHAR(100) NOT NULL, 
  email VARCHAR(254) NOT NULL, 
  password_hash VARCHAR(255) NOT NULL, 
  `role` VARCHAR(12) NOT NULL, 
  session_version INTEGER NOT NULL, 
  created_at DATETIME NOT NULL, 
  PRIMARY KEY (id), 
  UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  actor_id INTEGER, 
  action VARCHAR(120) NOT NULL, 
  created_at DATETIME NOT NULL, 
  PRIMARY KEY (id), 
  FOREIGN KEY(actor_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  user_id INTEGER NOT NULL, 
  designer_id INTEGER NOT NULL, 
  day DATE NOT NULL, 
  time VARCHAR(5) NOT NULL, 
  slot VARCHAR(5), 
  message TEXT NOT NULL, 
  status VARCHAR(16) NOT NULL, 
  created_at DATETIME NOT NULL, 
  PRIMARY KEY (id), 
  CONSTRAINT uq_designer_day_slot UNIQUE (designer_id, day, slot), 
  FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
  FOREIGN KEY(designer_id) REFERENCES designers (id),
  KEY ix_bookings_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS favorites (
  user_id INTEGER NOT NULL, 
  design_id INTEGER NOT NULL, 
  PRIMARY KEY (user_id, design_id), 
  FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
  FOREIGN KEY(design_id) REFERENCES designs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER NOT NULL AUTO_INCREMENT, 
  user_id INTEGER NOT NULL, 
  name VARCHAR(100) NOT NULL, 
  category VARCHAR(40) NOT NULL, 
  wall VARCHAR(7) NOT NULL, 
  floor VARCHAR(16) NOT NULL, 
  width FLOAT NOT NULL, 
  depth FLOAT NOT NULL, 
  furniture JSON NOT NULL, 
  updated_at DATETIME NOT NULL, 
  PRIMARY KEY (id), 
  FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE,
  KEY ix_rooms_user_id (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
