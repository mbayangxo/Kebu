import React from 'react';
import {createRoot} from 'react-dom/client';
import {ArtistStory} from '../../app/components/create/artist-story';
createRoot(document.getElementById('root')).render(<ArtistStory base="https://www.maylecor.com" photo="PHOTO_ASSET" logo="LOGO_ASSET"/>);
