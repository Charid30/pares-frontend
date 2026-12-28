// Admin — offres commerciales (écran commun : shared/components/demandes-gestion).
import { Component } from '@angular/core';
import { DemandesGestion } from '../../../../shared/components/demandes-gestion/demandes-gestion';

@Component({
  selector: 'app-offres-list',
  standalone: true,
  imports: [DemandesGestion],
  template: '<app-demandes-gestion module="OFFRE" espace="admin" />',
})
export class OffresList {}
