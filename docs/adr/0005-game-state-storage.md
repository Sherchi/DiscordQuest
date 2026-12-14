# Combine relational records with JSONB simulation state

Cross-server character lists and rankings need queryable identities, relationships and contribution totals. Keep these in relational columns and store nested simulation details such as equipment and spells in JSONB to preserve the existing game model. Give each field one authoritative location so dashboard queries and simulation updates cannot disagree about which value to use.
